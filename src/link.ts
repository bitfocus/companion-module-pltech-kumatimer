/**
 * Connection logic that does not need Companion to run (so it can be tested):
 * when a missed poll means "offline", and how a refused command is described.
 *
 * Background (audit Nov 2026, 8.2 - 8.4): the host answers /api/status without a
 * password, so a wrong password left the connection green while every button did
 * nothing; any refused command (Lite, Limitimer RX, unknown layout) flipped the whole
 * connection to "Connection Failure" for half a second; and one lost poll wiped every
 * variable and feedback on the Stream Deck.
 */

/** Consecutive failed status polls before the host is treated as offline. */
export const OFFLINE_AFTER_FAILS = 3

export type RefusalKind = 'auth' | 'rate' | 'lite' | 'locked' | 'not_found' | 'bad_request' | 'other'

export interface Refusal {
	kind: RefusalKind
	/** Short text for the operator (variable `last_command_error`, connection status). */
	text: string
	/** True when the cause is the connection's configuration (password), not this one press. */
	config: boolean
}

function errorCode(body: string): string {
	try {
		const j = JSON.parse(body) as { error?: unknown; message?: unknown }
		if (j && typeof j.error === 'string') return j.error
	} catch {
		// not JSON: fall through
	}
	return ''
}

/** Describe a non-2xx answer of POST /api/command. */
export function describeRefusal(httpStatus: number, body: string, hasPassword: boolean): Refusal {
	const code = errorCode(body)
	if (httpStatus === 401) {
		return {
			kind: 'auth',
			text: hasPassword
				? 'Wrong control password — check the Password field of this connection'
				: 'The host requires a control password — set it in this connection',
			config: true,
		}
	}
	if (httpStatus === 429) {
		return {
			kind: 'rate',
			text: 'Too many wrong passwords — the host is refusing commands from this computer for a few minutes',
			config: true,
		}
	}
	if (httpStatus === 403) {
		return {
			kind: 'lite',
			text: code === 'full_required' || !code ? 'Refused: this needs a Full licence on the host' : `Refused: ${code}`,
			config: false,
		}
	}
	if (httpStatus === 409) {
		return {
			kind: 'locked',
			text:
				code === 'limitimer_rx_active' ? 'Refused: Limitimer RX is driving the clock' : `Refused: ${code || 'busy'}`,
			config: false,
		}
	}
	if (httpStatus === 404)
		return { kind: 'not_found', text: `Not found: ${code || 'no such item on the host'}`, config: false }
	if (httpStatus === 400 || httpStatus === 413) {
		return { kind: 'bad_request', text: `Rejected: ${code || 'invalid value'}`, config: false }
	}
	return { kind: 'other', text: `Host answered HTTP ${httpStatus}${code ? ' ' + code : ''}`, config: false }
}

/** Counts failed polls; tells the caller when to give up on the last known state. */
export class PollHealth {
	private fails = 0
	/** A poll succeeded. */
	ok(): void {
		this.fails = 0
	}
	/** A poll failed. Returns true when the host should now be shown as offline. */
	failed(): boolean {
		this.fails++
		return this.fails >= OFFLINE_AFTER_FAILS
	}
	get failures(): number {
		return this.fails
	}
}

/**
 * A numeric action option, or null when it is not a usable number. Options saved by an
 * older module version can be missing: Number(undefined) is NaN, which became `null` in
 * the JSON body and a 400 from the host (audit 8.14).
 */
export function numOpt(v: unknown, o: { min?: number; max?: number; int?: boolean } = {}): number | null {
	if (v === null || v === undefined || v === '' || typeof v === 'boolean') return null
	let n = Number(v)
	if (!Number.isFinite(n)) return null
	if (o.int) n = Math.trunc(n)
	if (o.min !== undefined && n < o.min) return null
	if (o.max !== undefined && n > o.max) return null
	return n
}
