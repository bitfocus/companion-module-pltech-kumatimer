import type {
	CompanionStaticUpgradeScript,
	CompanionStaticUpgradeProps,
	CompanionStaticUpgradeResult,
	CompanionUpgradeContext,
} from '@companion-module/base'
import type { KumaConfig, KumaSecrets } from './types.js'

type Props = CompanionStaticUpgradeProps<KumaConfig, KumaSecrets>
type Result = CompanionStaticUpgradeResult<KumaConfig, KumaSecrets>

const NO_CHANGE: Result = { updatedConfig: null, updatedActions: [], updatedFeedbacks: [] }

/**
 * v2.1.1 — the `password` field was added after the first releases, so a
 * connection saved by an older module has no `password` key (it reads back
 * as `undefined`). Backfill the empty default for any pre-existing connection.
 * Read through an index type to detect a genuinely missing key. (The next
 * script then moves the value into the secrets store.)
 */
export function backfillPassword(_context: CompanionUpgradeContext<KumaConfig>, props: Props): Result {
	const raw = props.config as Record<string, unknown> | null
	if (raw && typeof raw['password'] !== 'string') {
		raw['password'] = ''
		return { updatedConfig: raw as unknown as KumaConfig, updatedActions: [], updatedFeedbacks: [] }
	}
	return NO_CHANGE
}

/**
 * Audit 8.9 (Paweł, 17 Nov 2026) — the control password moves from the plain
 * config into Companion's secrets store (`secret-text` field). The old value is
 * carried over, so an existing connection keeps working after the update; a
 * password already in the secrets store is never overwritten.
 */
export function passwordToSecrets(_context: CompanionUpgradeContext<KumaConfig>, props: Props): Result {
	const raw = props.config as Record<string, unknown> | null
	if (!raw || !Object.prototype.hasOwnProperty.call(raw, 'password')) return NO_CHANGE
	const legacy = typeof raw['password'] === 'string' ? raw['password'] : ''
	const current = (props.secrets ?? {}) as Record<string, unknown>
	const kept = typeof current['password'] === 'string' && current['password'] !== '' ? current['password'] : legacy
	delete raw['password']
	return {
		updatedConfig: raw as unknown as KumaConfig,
		updatedSecrets: { ...(current as KumaSecrets), password: kept },
		updatedActions: [],
		updatedFeedbacks: [],
	}
}

const UpgradeScripts: CompanionStaticUpgradeScript<KumaConfig, KumaSecrets>[] = [backfillPassword, passwordToSecrets]

export { UpgradeScripts }
export default UpgradeScripts
