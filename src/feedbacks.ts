import { combineRgb, type CompanionFeedbackDefinitions } from '@companion-module/base'
import type { KumaApiStatus } from './types.js'
import { KP_SLOTS, TCR_LANE_CHOICES, TCR_LANES, groupStatus, inputState, laneLineActive, type TcrLane } from './tcr.js'

// While the display is hidden the host reports status "hidden" in place of the clock
// state; the clock itself is told by `paused` / `timer_running` / `overtime` (audit 8.7).
export function clockState(s: KumaApiStatus): string | undefined {
	if (s.status !== 'hidden') return s.status
	if (s.paused) return 'paused'
	if (s.is_countup && s.timer_running) return 'countup'
	if (s.timer_running) return s.overtime ? 'overtime' : 'live'
	return typeof s.timer_running === 'boolean' ? 'standby' : undefined
}

export function setupFeedbacks(
	lastStatus: () => KumaApiStatus,
	lastCommandError: () => string = () => '',
): CompanionFeedbackDefinitions {
	return {
		command_refused: {
			name: 'Last command was refused by the host',
			description:
				'On while the most recent command was refused (wrong password, Full licence needed, Limitimer RX, ' +
				'unknown layout, bad value). The reason is in the variable $(pltech-kumatimer:last_command_error).',
			type: 'boolean',
			defaultStyle: { bgcolor: combineRgb(200, 0, 0), color: combineRgb(255, 255, 255) },
			options: [],
			callback: () => !!lastCommandError(),
		},
		is_live: {
			name: 'Timer is LIVE',
			type: 'boolean',
			defaultStyle: { bgcolor: combineRgb(0, 180, 0), color: combineRgb(255, 255, 255) },
			options: [],
			callback: () => clockState(lastStatus()) === 'live',
		},
		is_paused: {
			name: 'Timer is PAUSED',
			type: 'boolean',
			defaultStyle: { bgcolor: combineRgb(255, 170, 0), color: combineRgb(0, 0, 0) },
			options: [],
			callback: () => clockState(lastStatus()) === 'paused',
		},
		is_standby: {
			name: 'Timer in STANDBY',
			type: 'boolean',
			defaultStyle: { bgcolor: combineRgb(60, 60, 60), color: combineRgb(200, 200, 200) },
			options: [],
			callback: () => clockState(lastStatus()) === 'standby',
		},
		is_hidden: {
			name: 'Display is HIDDEN',
			type: 'boolean',
			defaultStyle: { bgcolor: combineRgb(80, 0, 0), color: combineRgb(255, 100, 100) },
			options: [],
			callback: () => lastStatus().status === 'hidden',
		},
		is_overtime: {
			name: 'Timer in OVERTIME',
			type: 'boolean',
			defaultStyle: { bgcolor: combineRgb(200, 0, 0), color: combineRgb(255, 255, 255) },
			options: [],
			callback: () => !!lastStatus().overtime,
		},
		is_cue_active: {
			name: 'Cue is active (by index)',
			type: 'boolean',
			defaultStyle: { bgcolor: combineRgb(0, 210, 100), color: combineRgb(0, 0, 0) },
			options: [{ type: 'number', id: 'index', label: 'Cue index (0 = first)', default: 0, min: 0, max: 999 }],
			callback: (feedback: { options: Record<string, unknown> }) =>
				Number(lastStatus().cue_index) === Number(feedback.options['index']),
		},
		low_time: {
			name: 'Low time warning (progress below threshold)',
			type: 'boolean',
			defaultStyle: { bgcolor: combineRgb(220, 50, 50), color: combineRgb(255, 255, 255) },
			options: [{ type: 'number', id: 'threshold', label: 'Threshold % (e.g. 20)', default: 20, min: 1, max: 99 }],
			callback: (feedback: { options: Record<string, unknown> }) => {
				const p = Number(lastStatus().progress ?? 100)
				return p > 0 && p <= Number(feedback.options['threshold'])
			},
		},
		sms_active: {
			name: 'SMS message is active',
			type: 'boolean',
			defaultStyle: { bgcolor: combineRgb(0, 100, 200), color: combineRgb(255, 255, 255) },
			options: [],
			callback: () => !!lastStatus().sms_active,
		},
		is_countup: {
			name: 'Timer is COUNT UP',
			type: 'boolean',
			defaultStyle: { bgcolor: combineRgb(200, 100, 0), color: combineRgb(255, 255, 255) },
			options: [],
			// /api/status exposes count-up via the `status` enum ('countup'),
			// NOT a separate `is_countup` field — reading the latter left this
			// feedback permanently false (audit, Jun 2026).
			callback: () => lastStatus().status === 'countup',
		},

		// ─── QLab follow ──────────────────────────────────────────────
		qlab_following: {
			// Source-neutral on the host (true for QLab, Mitti, Millumin AND KumaPoint);
			// the id keeps its legacy qlab_ prefix for saved buttons.
			name: 'TCR: following a running cue/clip (QLab / Mitti / Millumin / KumaPoint)',
			type: 'boolean',
			defaultStyle: { bgcolor: combineRgb(0, 150, 90), color: combineRgb(255, 255, 255) },
			options: [],
			callback: () => !!lastStatus().qlab_following,
		},
		qlab_follow_idle: {
			name: 'QLab: follow enabled but no cue (idle)',
			type: 'boolean',
			defaultStyle: { bgcolor: combineRgb(150, 110, 0), color: combineRgb(0, 0, 0) },
			options: [],
			callback: () => {
				const s = lastStatus()
				// `qlab_following` is source-neutral (any source driving the clock). QLab is idle
				// when it is not the one drawing a clip, whatever another source does (audit 8.22).
				const qlabBusy = s.tcr_active_source === 'qlab' || (s.tcr_source === 'qlab' && !!s.qlab_following)
				return !!s.qlab_follow_enabled && !qlabBusy && !s.qlab_hold
			},
		},
		qlab_hold: {
			name: 'TCR: HIDDEN (audition hold armed) — any source',
			type: 'boolean',
			defaultStyle: { bgcolor: combineRgb(170, 119, 17), color: combineRgb(0, 0, 0) },
			options: [],
			callback: () => !!lastStatus().qlab_hold,
		},
		qlab_follow_enabled: {
			name: 'QLab: follow is enabled',
			type: 'boolean',
			defaultStyle: { bgcolor: combineRgb(0, 90, 60), color: combineRgb(255, 255, 255) },
			options: [],
			callback: () => !!lastStatus().qlab_follow_enabled,
		},
		qlab_triggers_enabled: {
			name: 'QLab: triggers are enabled',
			type: 'boolean',
			defaultStyle: { bgcolor: combineRgb(0, 90, 60), color: combineRgb(255, 255, 255) },
			options: [],
			callback: () => !!lastStatus().qlab_triggers_enabled,
		},

		// ─── Source-neutral TCR (QLab / Mitti / Millumin / KumaPoint) ───
		tcr_following: {
			name: 'TCR: a follow source is driving the timer',
			type: 'boolean',
			defaultStyle: { bgcolor: combineRgb(0, 150, 90), color: combineRgb(255, 255, 255) },
			options: [],
			// Older hosts only have the legacy flag (already source-neutral there).
			callback: () => !!(lastStatus().tcr_following ?? lastStatus().qlab_following),
		},
		tcr_source_is: {
			name: 'TCR: selected source is …',
			type: 'boolean',
			defaultStyle: { bgcolor: combineRgb(0, 90, 60), color: combineRgb(255, 255, 255) },
			options: [
				{
					type: 'dropdown',
					id: 'source',
					label: 'Source',
					default: 'kumapoint',
					choices: [
						{ id: 'qlab', label: 'QLab' },
						{ id: 'mitti', label: 'Mitti' },
						{ id: 'millumin', label: 'Millumin' },
						{ id: 'kumapoint', label: 'KumaPoint (PowerPoint)' },
						{ id: 'off', label: 'Off' },
					],
				},
			],
			callback: (feedback: { options: Record<string, unknown> }) =>
				String(lastStatus().tcr_source ?? 'off').toLowerCase() === String(feedback.options['source']),
		},

		// ─── Multi-source TCR + KumaPoint presenter machines (host 13 Oct 2026) ───
		tcr_lane_active: {
			name: 'TCR: this source has a line up',
			type: 'boolean',
			defaultStyle: { bgcolor: combineRgb(0, 150, 90), color: combineRgb(255, 255, 255) },
			options: [
				{
					type: 'dropdown',
					id: 'lane',
					label: 'Source',
					default: 'kumapoint',
					choices: TCR_LANE_CHOICES,
				},
			],
			callback: (feedback: { options: Record<string, unknown> }) => {
				const lane = String(feedback.options['lane'])
				return (TCR_LANES as readonly string[]).includes(lane) && laneLineActive(lastStatus(), lane as TcrLane)
			},
		},
		tcr_active_source_is: {
			name: 'TCR: the line shown now belongs to …',
			type: 'boolean',
			defaultStyle: { bgcolor: combineRgb(0, 90, 60), color: combineRgb(255, 255, 255) },
			options: [
				{
					type: 'dropdown',
					id: 'source',
					label: 'Source',
					default: 'qlab',
					choices: [
						{ id: 'qlab', label: 'QLab' },
						{ id: 'mitti', label: 'Mitti' },
						{ id: 'millumin', label: 'Millumin' },
						{ id: 'kumapoint', label: 'PowerPoint (any group)' },
					],
				},
			],
			// Lanes kumapoint2..4 are PowerPoint groups too, so match on the prefix.
			callback: (feedback: { options: Record<string, unknown> }) => {
				const active = String(lastStatus().tcr_active_source ?? '').toLowerCase()
				const want = String(feedback.options['source'])
				return want === 'kumapoint' ? active.startsWith('kumapoint') : active === want
			},
		},
		kp_backup_on_air: {
			name: 'PowerPoint: a BACKUP machine is on air',
			type: 'boolean',
			defaultStyle: { bgcolor: combineRgb(200, 100, 0), color: combineRgb(255, 255, 255) },
			options: [
				{
					type: 'dropdown',
					id: 'group',
					label: 'Group',
					default: '0',
					choices: [
						{ id: '0', label: 'Any group' },
						...Array.from({ length: KP_SLOTS }, (_v, i) => ({ id: String(i + 1), label: `Group ${i + 1}` })),
					],
				},
			],
			callback: (feedback: { options: Record<string, unknown> }) => {
				const n = Number(feedback.options['group'])
				if (!n) return !!lastStatus().kumapoint_backup_active
				return !!groupStatus(lastStatus(), n)?.using_backup
			},
		},
		kp_diverged: {
			name: 'PowerPoint: primary and backup disagree on the time left',
			type: 'boolean',
			defaultStyle: { bgcolor: combineRgb(200, 0, 0), color: combineRgb(255, 255, 255) },
			options: [
				{
					type: 'dropdown',
					id: 'group',
					label: 'Group',
					default: '0',
					choices: [
						{ id: '0', label: 'Any group' },
						...Array.from({ length: KP_SLOTS }, (_v, i) => ({ id: String(i + 1), label: `Group ${i + 1}` })),
					],
				},
			],
			callback: (feedback: { options: Record<string, unknown> }) => {
				const n = Number(feedback.options['group'])
				if (!n) return !!lastStatus().kumapoint_diverged
				return !!groupStatus(lastStatus(), n)?.diverged
			},
		},
		kp_machine_state: {
			name: 'PowerPoint machine: is playing / idle / has NO SIGNAL',
			type: 'boolean',
			defaultStyle: { bgcolor: combineRgb(200, 0, 0), color: combineRgb(255, 255, 255) },
			options: [
				{
					type: 'dropdown',
					id: 'machine',
					label: 'Machine (row order in Settings)',
					default: '1',
					choices: Array.from({ length: KP_SLOTS }, (_v, i) => ({ id: String(i + 1), label: `Machine ${i + 1}` })),
				},
				{
					type: 'dropdown',
					id: 'state',
					label: 'State',
					default: 'NO SIGNAL',
					choices: [
						{ id: 'NO SIGNAL', label: 'No signal' },
						{ id: 'IDLE', label: 'Idle (connected)' },
						{ id: 'PLAYING', label: 'Playing' },
					],
				},
			],
			callback: (feedback: { options: Record<string, unknown> }) => {
				const inp = (lastStatus().kumapoint_inputs ?? [])[Number(feedback.options['machine']) - 1]
				if (!inp) return false
				return inputState(inp).startsWith(String(feedback.options['state']))
			},
		},

		// ─── Time Glide / Time Jump / display mode / layout ───
		time_glide_active: {
			name: 'Time Glide: a glide is running',
			type: 'boolean',
			defaultStyle: { bgcolor: combineRgb(200, 100, 0), color: combineRgb(255, 255, 255) },
			options: [],
			callback: () => !!lastStatus().warp_active,
		},
		time_jump_active: {
			name: 'Time Jump: a jump is running',
			type: 'boolean',
			defaultStyle: { bgcolor: combineRgb(200, 100, 0), color: combineRgb(255, 255, 255) },
			options: [],
			callback: () => !!lastStatus().jump_active,
		},
		display_mode_is: {
			name: 'Display mode is … (TIMER / CLOCK)',
			type: 'boolean',
			defaultStyle: { bgcolor: combineRgb(0, 110, 70), color: combineRgb(255, 255, 255) },
			options: [
				{
					type: 'dropdown',
					id: 'mode',
					label: 'Mode',
					default: 'CLOCK',
					choices: [
						{ id: 'TIMER', label: 'Timer' },
						{ id: 'CLOCK', label: 'Clock' },
					],
				},
			],
			callback: (feedback: { options: Record<string, unknown> }) =>
				String(lastStatus().display_mode ?? 'TIMER').toUpperCase() === String(feedback.options['mode']),
		},
		layout_is_active: {
			name: 'Layout preset is the active one',
			type: 'boolean',
			defaultStyle: { bgcolor: combineRgb(0, 110, 70), color: combineRgb(255, 255, 255) },
			options: [
				{
					type: 'dropdown',
					id: 'mode',
					label: 'Match by',
					default: 'slot',
					choices: [
						{ id: 'slot', label: 'Slot number' },
						{ id: 'name', label: 'Name' },
					],
				},
				{
					type: 'number',
					id: 'slot',
					label: 'Slot (1 = first) — used when "Match by" = Slot number',
					default: 1,
					min: 1,
					max: 99,
				},
				{
					type: 'textinput',
					id: 'name',
					label: 'Preset name — used when "Match by" = Name',
					default: '',
				},
			],
			// Same two ways to address a preset as the Recall Layout Preset action,
			// so a button can recall a layout and light up while it is active.
			callback: (feedback: { options: Record<string, unknown> }) => {
				const s = lastStatus()
				const active = s.layout_preset_active ?? ''
				if (!active) return false
				const presets = s.layout_presets ?? []
				const hit =
					feedback.options['mode'] === 'name'
						? presets.find(
								(p) =>
									String(p.name).trim().toLowerCase() ===
									String((feedback.options['name'] as string | undefined) ?? '')
										.trim()
										.toLowerCase(),
							)
						: presets.find((p) => Number(p.slot) === Number(feedback.options['slot']))
				return !!hit && hit.id === active
			},
		},

		// ─── v1.19.0: OMT / LTC Generator / Chase to Timecode / DSAN RX ───
		omt_enabled: {
			name: 'OMT: output is enabled',
			type: 'boolean',
			defaultStyle: { bgcolor: combineRgb(0, 90, 60), color: combineRgb(255, 255, 255) },
			options: [],
			callback: () => !!lastStatus().omt_enabled,
		},
		omt_active: {
			name: 'OMT: sender is live',
			type: 'boolean',
			defaultStyle: { bgcolor: combineRgb(0, 150, 90), color: combineRgb(255, 255, 255) },
			options: [],
			callback: () => !!lastStatus().omt_active,
		},
		ltc_generator_enabled: {
			name: 'LTC Generator: is enabled',
			type: 'boolean',
			defaultStyle: { bgcolor: combineRgb(0, 90, 60), color: combineRgb(255, 255, 255) },
			options: [],
			callback: () => !!lastStatus().ltc_tx_enabled,
		},
		ltc_generator_active: {
			name: 'LTC Generator: transport is live',
			type: 'boolean',
			defaultStyle: { bgcolor: combineRgb(0, 150, 90), color: combineRgb(255, 255, 255) },
			options: [],
			callback: () => !!lastStatus().ltc_tx_active,
		},
		ltc_chase_enabled: {
			name: 'Chase to Timecode: is enabled',
			type: 'boolean',
			defaultStyle: { bgcolor: combineRgb(0, 90, 60), color: combineRgb(255, 255, 255) },
			options: [],
			callback: () => !!lastStatus().ltc_chase_enabled,
		},
		ltc_chase_active: {
			// The host sets this flag while a cue fired by the chase is running (not while it
			// counts down to the target) — the name says so now (audit 8.20).
			name: 'Chase to Timecode: a chased cue is running',
			type: 'boolean',
			defaultStyle: { bgcolor: combineRgb(0, 150, 90), color: combineRgb(255, 255, 255) },
			options: [],
			callback: () => !!lastStatus().ltc_chase_active,
		},
		dsan_rx_active: {
			// The flag says the RX reader runs, not that frames arrive (audit 8.20).
			name: 'DSAN Limitimer: RX mode is running',
			type: 'boolean',
			defaultStyle: { bgcolor: combineRgb(0, 150, 90), color: combineRgb(255, 255, 255) },
			options: [],
			callback: () => !!lastStatus().dsan_rx_active,
		},

		// ─── v1.19.1: Blackmagic DeckLink output ───
		blackmagic_active: {
			// No "enabled" counterpart — Blackmagic has no persisted config
			// flag (unlike omt_enabled etc.), so this is the only state bit.
			name: 'Blackmagic: output is live',
			type: 'boolean',
			defaultStyle: { bgcolor: combineRgb(0, 150, 90), color: combineRgb(255, 255, 255) },
			options: [],
			callback: () => !!lastStatus().blackmagic_active,
		},

		// ─── Overtime blink switch (host BLINK button, host v1.21.0+) ───
		blink_overtime_on: {
			name: 'Overtime blink is on',
			type: 'boolean',
			defaultStyle: { bgcolor: combineRgb(220, 140, 0), color: combineRgb(255, 255, 255) },
			options: [],
			callback: () => lastStatus().blink_overtime === true, // dark while offline (audit 8.12)
		},

		// ─── Opening animation (animated countdown) ───
		opener_active: {
			name: 'Opening animation: on the outputs now',
			type: 'boolean',
			defaultStyle: { bgcolor: combineRgb(160, 60, 200), color: combineRgb(255, 255, 255) },
			options: [],
			callback: () => !!lastStatus().opener_active,
		},
		opener_look_is: {
			name: 'Opening animation: this look is selected',
			type: 'boolean',
			defaultStyle: { bgcolor: combineRgb(0, 120, 200), color: combineRgb(255, 255, 255) },
			options: [
				{
					type: 'dropdown' as const,
					id: 'look',
					label: 'Look',
					default: 'neon',
					choices: [
						{ id: 'neon', label: 'Neon' },
						{ id: 'roll', label: 'Flip (gold tiles)' },
						{ id: 'glitch', label: 'Glitch' },
					],
				},
			],
			callback: (feedback: { options: Record<string, unknown> }) =>
				// No status (offline) = no look selected (audit 8.22).
				typeof lastStatus().opener_look === 'string' &&
				String(lastStatus().opener_look) === String(feedback.options['look']),
		},
	}
}
