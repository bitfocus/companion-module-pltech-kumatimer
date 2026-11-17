import { describe, it, expect, vi } from 'vitest'
import { setupActions } from '../src/actions.js'

// CompanionActionDefinitions is a type-only import — no runtime mock needed.
vi.mock('@companion-module/base', () => ({}))

type ActionCallback = (action?: { options: Record<string, unknown> }) => Promise<void>

function getCallbackAndMock(id: string): {
	callback: ActionCallback
	sendCommand: ReturnType<typeof vi.fn>
} {
	const sendCommand = vi.fn().mockResolvedValue(undefined)
	const actions = setupActions(sendCommand)
	const action = actions[id] as { callback: ActionCallback }
	return { callback: action.callback, sendCommand }
}

describe('setupActions', () => {
	it('exposes all 34 actions', () => {
		const { sendCommand } = getCallbackAndMock('start')
		const actions = setupActions(sendCommand)
		const ids = Object.keys(actions)
		const expected = [
			'start',
			'pause',
			'reset',
			'hide',
			'add_minute',
			'sub_minute',
			'adjust_time',
			'cut_nudge',
			'load_time',
			'load_time_mmss',
			'load_time_hhmmss',
			'preset',
			'load_cue',
			'next_cue',
			'prev_cue',
			'set_mode',
			'send_sms',
			'cancel_sms',
			'count_up',
			'qlab_hold',
			'qlab_follow_enable',
			'qlab_triggers_enable',
			'qlab_set_follow_cue',
			'recall_layout',
			'omt_enable',
			'ltc_generator_enable',
			'ltc_chase_enable',
			'blackmagic_enable',
			'blink_overtime',
			'opener_enable',
			'opener_look',
			'warp_time',
			'warp_duration',
			'cancel_warp',
			'cancel_jump',
		]
		expect(ids).toHaveLength(35)
		for (const id of expected) expect(ids).toContain(id)
	})

	describe('simple command actions (no options)', () => {
		const simple: Array<[string, string]> = [
			['start', 'start'],
			['pause', 'pause'],
			['reset', 'reset'],
			['hide', 'hide'],
			['add_minute', 'add_minute'],
			['sub_minute', 'sub_minute'],
			['next_cue', 'next_cue'],
			['prev_cue', 'prev_cue'],
			['cancel_sms', 'cancel_sms'],
			['count_up', 'count_up'],
		]

		for (const [actionId, command] of simple) {
			it(`${actionId} calls sendCommand('${command}')`, async () => {
				const { callback, sendCommand } = getCallbackAndMock(actionId)
				await callback()
				expect(sendCommand).toHaveBeenCalledOnce()
				expect(sendCommand).toHaveBeenCalledWith(command)
			})
		}
	})

	describe('v1.19.0 toggle actions', () => {
		const cases: Array<[string, string, string]> = [
			['omt_enable', 'omt_enable', 'omt_enabled'],
			['ltc_generator_enable', 'ltc_generator_enable', 'ltc_tx_enabled'],
			['ltc_chase_enable', 'ltc_chase_enable', 'ltc_chase_enabled'],
		]
		for (const [actionId, command, statusKey] of cases) {
			it(`${actionId} sends explicit on/off`, async () => {
				const sendCommand = vi.fn().mockResolvedValue(undefined)
				const actions = setupActions(sendCommand, () => ({ [statusKey]: false }))
				const action = actions[actionId] as {
					callback: (a: { options: Record<string, unknown> }) => Promise<void>
				}
				await action.callback({ options: { mode: 'on' } })
				expect(sendCommand).toHaveBeenCalledWith(command, { on: true })
				await action.callback({ options: { mode: 'off' } })
				expect(sendCommand).toHaveBeenCalledWith(command, { on: false })
			})

			it(`${actionId} toggle mode flips the current status value`, async () => {
				const sendCommand = vi.fn().mockResolvedValue(undefined)
				const actions = setupActions(sendCommand, () => ({ [statusKey]: true }))
				const action = actions[actionId] as {
					callback: (a: { options: Record<string, unknown> }) => Promise<void>
				}
				await action.callback({ options: { mode: 'toggle' } })
				expect(sendCommand).toHaveBeenCalledWith(command, { on: false })
			})
		}
	})

	describe('load_time', () => {
		it('sends load_time with numeric seconds', async () => {
			const { callback, sendCommand } = getCallbackAndMock('load_time')
			await callback({ options: { seconds: 300 } })
			expect(sendCommand).toHaveBeenCalledWith('load_time', { seconds: 300 })
		})

		it('coerces string seconds to number', async () => {
			const { callback, sendCommand } = getCallbackAndMock('load_time')
			await callback({ options: { seconds: '120' } })
			expect(sendCommand).toHaveBeenCalledWith('load_time', { seconds: 120 })
		})
	})

	describe('load_time_mmss', () => {
		it('converts minutes + seconds to total seconds', async () => {
			const { callback, sendCommand } = getCallbackAndMock('load_time_mmss')
			await callback({ options: { minutes: 5, seconds: 30 } })
			expect(sendCommand).toHaveBeenCalledWith('load_time', { seconds: 330 })
		})

		it('sends nothing for 0:00 (the host refuses it; audit 8.14)', async () => {
			const { callback, sendCommand } = getCallbackAndMock('load_time_mmss')
			await callback({ options: { minutes: 0, seconds: 0 } })
			expect(sendCommand).not.toHaveBeenCalled()
		})

		it('a missing option (older saved action) is treated as 0, never NaN', async () => {
			const { callback, sendCommand } = getCallbackAndMock('load_time_mmss')
			await callback({ options: { minutes: 5 } })
			expect(sendCommand).toHaveBeenCalledWith('load_time', { seconds: 300 })
		})

		it('handles large values (1h = 60 min)', async () => {
			const { callback, sendCommand } = getCallbackAndMock('load_time_mmss')
			await callback({ options: { minutes: 60, seconds: 0 } })
			expect(sendCommand).toHaveBeenCalledWith('load_time', { seconds: 3600 })
		})
	})

	describe('load_time_hhmmss', () => {
		it('converts hours + minutes + seconds to total seconds', async () => {
			const { callback, sendCommand } = getCallbackAndMock('load_time_hhmmss')
			await callback({ options: { hours: 1, minutes: 30, seconds: 0 } })
			expect(sendCommand).toHaveBeenCalledWith('load_time', { seconds: 5400 })
		})

		it('sends nothing for 0:00:00', async () => {
			const { callback, sendCommand } = getCallbackAndMock('load_time_hhmmss')
			await callback({ options: { hours: 0, minutes: 0, seconds: 0 } })
			expect(sendCommand).not.toHaveBeenCalled()
		})

		it('handles minutes and seconds only', async () => {
			const { callback, sendCommand } = getCallbackAndMock('load_time_hhmmss')
			await callback({ options: { hours: 0, minutes: 5, seconds: 30 } })
			expect(sendCommand).toHaveBeenCalledWith('load_time', { seconds: 330 })
		})
	})

	describe('cut_nudge', () => {
		it('sends cut_nudge with a positive delta', async () => {
			const { callback, sendCommand } = getCallbackAndMock('cut_nudge')
			await callback({ options: { delta_seconds: 60 } })
			expect(sendCommand).toHaveBeenCalledWith('cut_nudge', { delta_seconds: 60 })
		})

		it('sends cut_nudge with a negative delta', async () => {
			const { callback, sendCommand } = getCallbackAndMock('cut_nudge')
			await callback({ options: { delta_seconds: -1 } })
			expect(sendCommand).toHaveBeenCalledWith('cut_nudge', { delta_seconds: -1 })
		})

		it('does nothing for a zero delta', async () => {
			const { callback, sendCommand } = getCallbackAndMock('cut_nudge')
			await callback({ options: { delta_seconds: 0 } })
			expect(sendCommand).not.toHaveBeenCalled()
		})

		it('coerces string delta_seconds to number', async () => {
			const { callback, sendCommand } = getCallbackAndMock('cut_nudge')
			await callback({ options: { delta_seconds: '30' } })
			expect(sendCommand).toHaveBeenCalledWith('cut_nudge', { delta_seconds: 30 })
		})
	})

	describe('preset', () => {
		it('sends preset with numeric index', async () => {
			const { callback, sendCommand } = getCallbackAndMock('preset')
			await callback({ options: { index: 3 } })
			expect(sendCommand).toHaveBeenCalledWith('preset', { index: 3 })
		})

		it('coerces string index to number', async () => {
			const { callback, sendCommand } = getCallbackAndMock('preset')
			await callback({ options: { index: '0' } })
			expect(sendCommand).toHaveBeenCalledWith('preset', { index: 0 })
		})
	})

	describe('load_cue', () => {
		it('sends load_cue with numeric index', async () => {
			const { callback, sendCommand } = getCallbackAndMock('load_cue')
			await callback({ options: { index: 2 } })
			expect(sendCommand).toHaveBeenCalledWith('load_cue', { index: 2 })
		})
	})

	describe('set_mode', () => {
		it('sends set_mode with TIMER mode', async () => {
			const { callback, sendCommand } = getCallbackAndMock('set_mode')
			await callback({ options: { mode: 'TIMER' } })
			expect(sendCommand).toHaveBeenCalledWith('set_mode', { mode: 'TIMER' })
		})

		it('sends set_mode with CLOCK mode', async () => {
			const { callback, sendCommand } = getCallbackAndMock('set_mode')
			await callback({ options: { mode: 'CLOCK' } })
			expect(sendCommand).toHaveBeenCalledWith('set_mode', { mode: 'CLOCK' })
		})
	})

	describe('send_sms', () => {
		it('sends send_sms with all fields correctly typed', async () => {
			const { callback, sendCommand } = getCallbackAndMock('send_sms')
			await callback({
				options: {
					text: 'Hello World',
					duration: 10,
					color: '#ffffff',
					border_color: '#ffaa00',
					size: 'medium',
					position: 'bottom',
					flash: false,
					scroll: true,
					fullscreen: false,
				},
			})
			expect(sendCommand).toHaveBeenCalledWith('send_sms', {
				text: 'Hello World',
				duration: 10,
				color: '#ffffff',
				border_color: '#ffaa00',
				size: 'medium',
				position: 'bottom',
				flash: false,
				scroll: true,
				fullscreen: false,
			})
		})

		it('coerces duration to number', async () => {
			const { callback, sendCommand } = getCallbackAndMock('send_sms')
			await callback({
				options: {
					text: 'test',
					duration: '15',
					color: '#fff',
					border_color: '#000',
					size: 'small',
					position: 'top',
					flash: false,
					scroll: false,
				},
			})
			const call = sendCommand.mock.calls[0]
			expect(call[1].duration).toBe(15)
		})

		it('coerces flash/scroll to boolean', async () => {
			const { callback, sendCommand } = getCallbackAndMock('send_sms')
			await callback({
				options: {
					text: 'Hi',
					duration: 5,
					color: '',
					border_color: '',
					size: '',
					position: '',
					flash: 1,
					scroll: 0,
				},
			})
			const call = sendCommand.mock.calls[0]
			expect(call[1].flash).toBe(true)
			expect(call[1].scroll).toBe(false)
			// empty / missing appearance options are left to the host's defaults (audit 8.14)
			expect(call[1].color).toBeUndefined()
			expect(call[1].size).toBeUndefined()
		})

		it('sends nothing for an empty message', async () => {
			const { callback, sendCommand } = getCallbackAndMock('send_sms')
			await callback({ options: { text: '   ', duration: 5 } })
			expect(sendCommand).not.toHaveBeenCalled()
		})
	})
})

// v2.5.0 — Time Glide / Time Jump control (host: warp_time, warp_duration,
// cancel_warp, cancel_jump).
describe('Time Glide / Time Jump actions (v2.5.0)', () => {
	it('warp_time sends the wall-clock target as hours/minutes/seconds numbers', async () => {
		const { callback, sendCommand } = getCallbackAndMock('warp_time')
		await callback({ options: { hours: '18', minutes: 30, seconds: 15 } })
		expect(sendCommand).toHaveBeenCalledWith('warp_time', { hours: 18, minutes: 30, seconds: 15 })
	})

	it('warp_duration sends the duration as hours/minutes/seconds numbers', async () => {
		const { callback, sendCommand } = getCallbackAndMock('warp_duration')
		await callback({ options: { hours: 0, minutes: 5, seconds: 0 } })
		expect(sendCommand).toHaveBeenCalledWith('warp_duration', { hours: 0, minutes: 5, seconds: 0 })
	})

	it.each([
		['cancel_warp', 'cancel_warp'],
		['cancel_jump', 'cancel_jump'],
	])('%s sends %s with no parameters', async (id, command) => {
		const { callback, sendCommand } = getCallbackAndMock(id)
		await callback()
		expect(sendCommand).toHaveBeenCalledWith(command)
	})

	it('warp_time options stay inside what the host accepts (0-23 / 0-59 / 0-59)', () => {
		const actions = setupActions(vi.fn())
		const opts = (actions['warp_time'] as unknown as { options: { id: string; min: number; max: number }[] }).options
		expect(opts.map((o) => [o.id, o.min, o.max])).toEqual([
			['hours', 0, 23],
			['minutes', 0, 59],
			['seconds', 0, 59],
		])
	})
})

describe('opening animation actions', () => {
	const run = async (id: string, options: Record<string, unknown>, status: Record<string, unknown> = {}) => {
		const sendCommand = vi.fn().mockResolvedValue(undefined)
		const actions = setupActions(sendCommand, () => status)
		const action = actions[id] as { callback: (a: { options: Record<string, unknown> }) => Promise<void> }
		await action.callback({ options })
		return sendCommand
	}

	it('on / off send set_opener with the state', async () => {
		expect(await run('opener_enable', { mode: 'on' })).toHaveBeenCalledWith('set_opener', { on: true })
		expect(await run('opener_enable', { mode: 'off' })).toHaveBeenCalledWith('set_opener', { on: false })
	})

	it('toggle reads what is on the outputs now (opener_active)', async () => {
		expect(await run('opener_enable', { mode: 'toggle' }, { opener_active: true })).toHaveBeenCalledWith('set_opener', {
			on: false,
		})
		expect(await run('opener_enable', { mode: 'toggle' }, { opener_active: false })).toHaveBeenCalledWith(
			'set_opener',
			{ on: true },
		)
	})

	it('toggle reads what is on the outputs now (opener_active)', async () => {
		expect(await run('opener_enable', { mode: 'toggle' }, { opener_active: true })).toHaveBeenCalledWith('set_opener', {
			on: false,
		})
		expect(await run('opener_enable', { mode: 'toggle' }, { opener_active: false })).toHaveBeenCalledWith(
			'set_opener',
			{ on: true },
		)
	})

	it('look action sends the chosen look, or next / prev', async () => {
		expect(await run('opener_look', { look: 'glitch' })).toHaveBeenCalledWith('set_opener', { look: 'glitch' })
		expect(await run('opener_look', { look: 'next' })).toHaveBeenCalledWith('set_opener', { look: 'next' })
		expect(await run('opener_look', { look: 'prev' })).toHaveBeenCalledWith('set_opener', { look: 'prev' })
	})
})

describe('overtime blink switch', () => {
	const run = async (options: Record<string, unknown>, status: Record<string, unknown> = {}) => {
		const sendCommand = vi.fn().mockResolvedValue(undefined)
		const actions = setupActions(sendCommand, () => status)
		const action = actions['blink_overtime'] as { callback: (a: { options: Record<string, unknown> }) => Promise<void> }
		await action.callback({ options })
		return sendCommand
	}

	it('on / off send set_config with the state', async () => {
		expect(await run({ mode: 'on' })).toHaveBeenCalledWith('set_config', { blink_overtime: true })
		expect(await run({ mode: 'off' })).toHaveBeenCalledWith('set_config', { blink_overtime: false })
	})

	it('toggle flips what the host reports; without a known state it does nothing (audit 8.5)', async () => {
		expect(await run({ mode: 'toggle' }, { blink_overtime: true })).toHaveBeenCalledWith('set_config', {
			blink_overtime: false,
		})
		expect(await run({ mode: 'toggle' }, { blink_overtime: false })).toHaveBeenCalledWith('set_config', {
			blink_overtime: true,
		})
		expect(await run({ mode: 'toggle' }, {})).not.toHaveBeenCalled()
		expect(await run({ mode: 'on' }, {})).toHaveBeenCalledWith('set_config', { blink_overtime: true })
	})

	it('a second press before the next poll flips back (audit 8.5)', async () => {
		const status: Record<string, unknown> = { blink_overtime: true }
		const sendCommand = vi.fn().mockResolvedValue(undefined)
		const defs = setupActions(sendCommand, () => status)
		const cb = (defs['blink_overtime'] as unknown as { callback: (a: unknown) => Promise<void> }).callback
		await cb({ options: { mode: 'toggle' } })
		await cb({ options: { mode: 'toggle' } })
		expect(sendCommand.mock.calls.map((c) => c[1])).toEqual([{ blink_overtime: false }, { blink_overtime: true }])
	})
})
