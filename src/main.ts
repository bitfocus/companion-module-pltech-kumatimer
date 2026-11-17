import { MODULE_VERSION } from './version.js'
import { InstanceBase, InstanceStatus, createModuleLogger, type SomeCompanionConfigField } from '@companion-module/base'
import { configFields } from './config.js'
import { type KumaApiStatus, type KumaConfig, type KumaSecrets, type KumaTypes } from './types.js'
import { setupActions } from './actions.js'
import { setupFeedbacks } from './feedbacks.js'
import { setupVariables, updateVariables, clearVariables } from './variables.js'
import { setupPresets } from './presets.js'
import UpgradeScripts from './upgrades.js'
import { PollHealth, describeRefusal } from './link.js'

const log = createModuleLogger('KUMA')

/** The control password: from the secrets store (audit 8.9). A value still in the
 * plain config (upgrade script not run yet) is used rather than silently dropped. */
export function controlPassword(config: KumaConfig | undefined, secrets: KumaSecrets | undefined): string {
	const fromSecrets = typeof secrets?.password === 'string' ? secrets.password.trim() : ''
	if (fromSecrets) return fromSecrets
	const legacy = (config as Record<string, unknown> | undefined)?.['password']
	return typeof legacy === 'string' ? legacy.trim() : ''
}

class KumaTimerInstance extends InstanceBase<KumaTypes> {
	config!: KumaConfig
	private _secrets: KumaSecrets | undefined
	private _pollTimer: ReturnType<typeof setInterval> | null = null
	private _polling = false
	private _lastStatus: KumaApiStatus = {}
	private _lastCuesJson = '[]'
	private _lastPresetsJson = '[]'
	private _pollCount = 19 // trigger cue/preset check on first poll
	private _health = new PollHealth()
	/** Bumped on every (re)start / stop: answers of an older run are ignored (audit 8.13). */
	private _gen = 0
	private _abort: AbortController | null = null
	/** Set while the host refuses our commands for a configuration reason (password). */
	private _configProblem = ''
	private _lastCommandError = ''
	private _destroyed = false

	// ─── Lifecycle ────────────────────────────────────────────────

	async init(config: KumaConfig, _isFirstInit: boolean, secrets: KumaSecrets): Promise<void> {
		this.config = config
		this._secrets = secrets
		this.log('info', `KUMA Timer module ${MODULE_VERSION} starting`)
		this.setActionDefinitions(
			setupActions(
				async (action, params) => this.sendCommand(action, params),
				() => this._lastStatus,
				// Companion (module API 2.x) resolves variables in options flagged
				// `useVariables` itself before the callback runs (audit 8.15).
			),
		)
		this.setFeedbackDefinitions(
			setupFeedbacks(
				() => this._lastStatus,
				() => this._lastCommandError,
			),
		)
		setupVariables(this)
		const { structure, presets } = setupPresets()
		this.setPresetDefinitions(structure, presets)
		this._startPolling()
	}

	async destroy(): Promise<void> {
		this._destroyed = true
		this._stopPolling()
	}

	async configUpdated(config: KumaConfig, secrets: KumaSecrets): Promise<void> {
		this.config = config
		this._secrets = secrets
		this._configProblem = '' // a new password / host deserves a fresh verdict
		this._lastStatus = {}
		this._health = new PollHealth()
		this._stopPolling()
		this._startPolling()
	}

	getConfigFields(): SomeCompanionConfigField[] {
		return configFields
	}

	// ─── Polling ─────────────────────────────────────────────────

	private _baseUrl(): string {
		const host = (this.config.host || '127.0.0.1').trim()
		const port = this.config.port || 5555
		return `http://${host}:${port}`
	}

	private _startPolling(): void {
		this._stopPolling()
		this._polling = false
		const interval = this.config.poll_interval || 500
		void this._poll()
		this._pollTimer = setInterval(() => {
			void this._poll()
		}, interval)
	}

	private _stopPolling(): void {
		this._gen++ // whatever is still in flight belongs to the past
		if (this._abort) {
			this._abort.abort()
			this._abort = null
		}
		if (this._pollTimer) {
			clearInterval(this._pollTimer)
			this._pollTimer = null
		}
	}

	/** Ok, unless the host is refusing our commands because of the password. */
	private _reportHealthy(data: KumaApiStatus): void {
		const hasPassword = !!controlPassword(this.config, this._secrets)
		if (this._configProblem) {
			this.updateStatus(InstanceStatus.BadConfig, this._configProblem)
		} else if (data.auth_required && !hasPassword) {
			// The host says up front that commands need a password and none is configured:
			// say so before the first button is pressed (audit 8.2).
			this.updateStatus(InstanceStatus.BadConfig, 'The host requires a control password — set it in this connection')
		} else {
			this.updateStatus(InstanceStatus.Ok)
		}
	}

	private async _poll(): Promise<void> {
		if (this._polling) return
		this._polling = true
		const gen = this._gen
		const abort = new AbortController()
		this._abort = abort
		const timer = setTimeout(() => abort.abort(), 2000)
		try {
			const res = await fetch(`${this._baseUrl()}/api/status`, { signal: abort.signal })
			if (!res.ok) throw new Error(`HTTP ${res.status}`)
			const data = (await res.json()) as KumaApiStatus
			if (gen !== this._gen || this._destroyed) return // config changed / module stopped meanwhile
			this._health.ok()
			this._lastStatus = data
			this._reportHealthy(data)
			updateVariables(this, data)
			this.setVariableValues({ last_command_error: this._lastCommandError })
			this.checkAllFeedbacks()
			// Regenerate presets every ~10s (every 20th poll at 500ms)
			this._pollCount++
			if (this._pollCount % 20 === 0) {
				// Cue buttons come from the cue LIST (cue_list_full), not from the host window's
				// list widget (`cues`), which is empty while the runsheet panel is hidden —
				// the preset library then showed "NO CUES" (audit 8.8).
				const cueNames = cueNamesOf(data)
				const newCues = JSON.stringify(cueNames)
				const newPresets = JSON.stringify(data.presets || [])
				if (newCues !== this._lastCuesJson || newPresets !== this._lastPresetsJson) {
					this._lastCuesJson = newCues
					this._lastPresetsJson = newPresets
					const { structure, presets } = setupPresets(cueNames, data.presets || [])
					this.setPresetDefinitions(structure, presets)
				}
			}
		} catch (e) {
			if (gen !== this._gen || this._destroyed) return
			// One lost poll is not "offline" (audit 8.4): a Wi-Fi hiccup or a busy host used to
			// blank every variable and feedback on the surface. The last known state stays up
			// until OFFLINE_AFTER_FAILS polls in a row have failed.
			if (this._health.failed()) {
				this._lastStatus = {}
				this.updateStatus(InstanceStatus.ConnectionFailure, (e as Error).message)
				clearVariables(this)
				this.checkAllFeedbacks()
			}
		} finally {
			clearTimeout(timer)
			if (this._abort === abort) this._abort = null
			if (gen === this._gen) this._polling = false
		}
	}

	// ─── HTTP command helper ──────────────────────────────────────

	async sendCommand(action: string, params: Record<string, unknown> = {}): Promise<void> {
		const url = `${this._baseUrl()}/api/command`
		const payload: Record<string, unknown> = { action, ...params }
		// Host gates /api/command on a `web_control_password` config field. When
		// set, every command must include `key` matching it (else 401 auth_required).
		// We only inject the key when configured — empty password = no-auth host,
		// no-key payload, host's `provided != configured_pwd` check sees both as
		// empty and lets the command through.
		const password = controlPassword(this.config, this._secrets)
		if (password) {
			payload['key'] = password
		}
		try {
			const res = await fetch(url, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(payload),
				signal: AbortSignal.timeout(3000),
			})
			if (this._destroyed) return
			if (res.ok) {
				// The host took it: any earlier password verdict is over.
				if (this._configProblem) {
					this._configProblem = ''
					this._reportHealthy(this._lastStatus)
				}
				this._setCommandError('')
				return
			}
			const msg = (await res.text()).trim()
			const refusal = describeRefusal(res.status, msg, !!password)
			log.warn(`Command '${action}' refused: HTTP ${res.status} ${msg}`)
			this._setCommandError(`${action}: ${refusal.text}`)
			if (refusal.config) {
				// Wrong / missing password, or locked out after wrong passwords. /api/status
				// keeps answering, so without this the connection looked healthy while every
				// button did nothing (audit 8.2). Stays until a command is accepted or the
				// connection is reconfigured — the poll no longer paints it over.
				this._configProblem = refusal.text
				this.updateStatus(InstanceStatus.BadConfig, refusal.text)
			}
			// Any other refusal (Lite, Limitimer RX, unknown layout, bad value) is about this
			// one command: the host is there and answering, so the connection status is left
			// alone (audit 8.3: it used to blink "Connection Failure").
		} catch (e) {
			// The poller decides whether the host is gone; one failed command does not.
			log.error(`HTTP error sending '${action}': ${(e as Error).message}`)
			this._setCommandError(`${action}: no answer from the host`)
		}
	}

	private _setCommandError(text: string): void {
		this._lastCommandError = text
		try {
			this.setVariableValues({ last_command_error: text })
			this.checkFeedbacks('command_refused')
		} catch {
			// not initialised yet
		}
	}

	/** For the `command_refused` feedback. */
	lastCommandError(): string {
		return this._lastCommandError
	}
}

/** Cue names for the generated cue buttons: the full cue list when the host sends it. */
export function cueNamesOf(data: KumaApiStatus): string[] {
	if (Array.isArray(data.cue_list_full) && data.cue_list_full.length) {
		return data.cue_list_full.map((c, i) => String(c?.name ?? '') || `Cue ${i + 1}`)
	}
	return data.cues || []
}

export default KumaTimerInstance
export { UpgradeScripts }
