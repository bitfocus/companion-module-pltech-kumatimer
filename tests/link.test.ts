import { describe, it, expect } from 'vitest'
import { describeRefusal, PollHealth, numOpt, OFFLINE_AFTER_FAILS } from '../src/link.js'
import { cueNamesOf } from '../src/main.js'
import { clockState, setupFeedbacks } from '../src/feedbacks.js'

describe('describeRefusal (audit 8.2, 8.3)', () => {
	it('a wrong or missing password is a configuration problem', () => {
		expect(describeRefusal(401, '{"error":"auth_required"}', true)).toMatchObject({ kind: 'auth', config: true })
		expect(describeRefusal(401, '', false).text).toMatch(/requires a control password/)
		expect(describeRefusal(429, '{"error":"rate_limited"}', true)).toMatchObject({ kind: 'rate', config: true })
	})
	it('a refused command is about that command, not the connection', () => {
		expect(describeRefusal(403, '{"error":"full_required"}', false)).toMatchObject({ kind: 'lite', config: false })
		expect(describeRefusal(409, '{"error":"limitimer_rx_active"}', false).text).toMatch(/Limitimer RX/)
		expect(describeRefusal(404, '{"error":"layout not found"}', false)).toMatchObject({
			kind: 'not_found',
			config: false,
		})
		expect(describeRefusal(400, 'not json', false)).toMatchObject({ kind: 'bad_request', config: false })
		expect(describeRefusal(500, '', false)).toMatchObject({ kind: 'other', config: false })
	})
})

describe('PollHealth (audit 8.4)', () => {
	it('stays online through isolated failures', () => {
		const h = new PollHealth()
		for (let i = 1; i < OFFLINE_AFTER_FAILS; i++) expect(h.failed()).toBe(false)
		h.ok()
		for (let i = 1; i < OFFLINE_AFTER_FAILS; i++) expect(h.failed()).toBe(false)
		expect(h.failed()).toBe(true)
	})
})

describe('numOpt (audit 8.14)', () => {
	it('refuses what is not a usable number', () => {
		expect(numOpt(undefined)).toBeNull()
		expect(numOpt('')).toBeNull()
		expect(numOpt('abc')).toBeNull()
		expect(numOpt(NaN)).toBeNull()
		expect(numOpt(true)).toBeNull()
		expect(numOpt(-1, { min: 0 })).toBeNull()
		expect(numOpt(2.7, { int: true })).toBe(2)
		expect(numOpt('5')).toBe(5)
	})
})

describe('cue presets and hidden display', () => {
	it('cue buttons come from the cue list, also when the host runsheet panel is hidden (audit 8.8)', () => {
		expect(cueNamesOf({ cues: [], cue_list_full: [{ name: 'Talk', min: 5 }, { min: 1 }] })).toEqual(['Talk', 'Cue 2'])
		expect(cueNamesOf({ cues: ['A'] })).toEqual(['A'])
	})
	it('the clock state behind a hidden display (audit 8.7)', () => {
		expect(clockState({ status: 'hidden', timer_running: true })).toBe('live')
		expect(clockState({ status: 'hidden', paused: true })).toBe('paused')
		expect(clockState({ status: 'hidden', timer_running: true, overtime: true })).toBe('overtime')
		expect(clockState({ status: 'hidden', timer_running: false })).toBe('standby')
		expect(clockState({ status: 'hidden' })).toBeUndefined() // old host: unknown
		const f = setupFeedbacks(() => ({ status: 'hidden', timer_running: true }))
		expect((f['is_live'] as unknown as { callback: () => boolean }).callback()).toBe(true)
	})
	it('offline: BLINK and the opener look are dark (audit 8.12, 8.22); refused-command feedback', () => {
		let err = ''
		const f = setupFeedbacks(
			() => ({}),
			() => err,
		)
		const cb = (id: string, o: Record<string, unknown> = {}): boolean =>
			(f[id] as unknown as { callback: (x: unknown) => boolean }).callback({ options: o })
		expect(cb('blink_overtime_on')).toBe(false)
		expect(cb('opener_look_is', { look: 'neon' })).toBe(false)
		expect(cb('command_refused')).toBe(false)
		err = 'send_sms: Refused'
		expect(cb('command_refused')).toBe(true)
	})
})
