import { describe, expect, it } from 'vitest'
import { passwordToSecrets, UpgradeScripts } from '../src/upgrades.js'
import { configFields } from '../src/config.js'
import type { KumaConfig, KumaSecrets } from '../src/types.js'

// Audit 8.9 (Paweł, 17 Nov 2026): the control password lives in Companion's
// secrets store. An existing connection must keep its password after the update.

const ctx = { currentConfig: { host: '127.0.0.1', port: 5555, poll_interval: 500 } as KumaConfig }

function run(config: Record<string, unknown> | null, secrets: Record<string, unknown> | null) {
	let cfg = config
	let sec = secrets
	for (const script of UpgradeScripts) {
		const res = script(ctx, {
			config: cfg as KumaConfig | null,
			secrets: sec as KumaSecrets | null,
			actions: [],
			feedbacks: [],
		})
		if (res.updatedConfig) cfg = res.updatedConfig as Record<string, unknown>
		if (res.updatedSecrets) sec = res.updatedSecrets as Record<string, unknown>
	}
	return { cfg, sec }
}

describe('control password moves to the secrets store', () => {
	it('an old connection keeps its password, and it leaves the plain config', () => {
		const { cfg, sec } = run({ host: '10.0.0.5', port: 5555, poll_interval: 500, password: 'show-pass' }, null)
		expect(sec).toEqual({ password: 'show-pass' })
		expect(cfg).toEqual({ host: '10.0.0.5', port: 5555, poll_interval: 500 })
	})

	it('a connection from before the password field gets an empty secret', () => {
		const { cfg, sec } = run({ host: '10.0.0.5', port: 5555, poll_interval: 500 }, null)
		expect(sec).toEqual({ password: '' })
		expect(cfg && 'password' in cfg).toBe(false)
	})

	it('a password already in the secrets store is never overwritten', () => {
		const res = passwordToSecrets(ctx, {
			config: { host: 'h', port: 1, poll_interval: 500, password: 'old' } as unknown as KumaConfig,
			secrets: { password: 'new' },
			actions: [],
			feedbacks: [],
		})
		expect(res.updatedSecrets).toEqual({ password: 'new' })
	})

	it('a connection already upgraded is left alone', () => {
		const props = {
			config: { host: 'h', port: 1, poll_interval: 500 } as KumaConfig,
			secrets: { password: 'x' },
			actions: [],
			feedbacks: [],
		}
		// (Companion runs each script once per connection, so backfillPassword never sees it again.)
		expect(passwordToSecrets(ctx, props).updatedConfig).toBeNull()
		expect(passwordToSecrets(ctx, props).updatedSecrets).toBeUndefined()
	})

	it('the field is a secret-text field', () => {
		const field = configFields.find((f) => f.id === 'password')
		expect(field?.type).toBe('secret-text')
	})
})
