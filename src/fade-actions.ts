import type { TargetOptions } from './controller.js'
import { sameColor, type RgbColor } from './color.js'
import { FADE_STEP_MS } from './fade.js'
import type ModuleInstance from './main.js'
import type { AssumedState } from './state.js'

/** What the brightness and color actions need from the module, so they can be tested without one. */
export type FadeHost = Pick<ModuleInstance, 'state' | 'fader' | 'controller' | 'setState' | 'log' | 'resolveDeviceId'>

const BRIGHTNESS_PREFIX = 'brightness:'
const COLOR_PREFIX = 'color:'
const MS_PER_SECOND = 1000
const FULL_BRIGHTNESS = 100

const clampPercent = (n: number): number => Math.min(FULL_BRIGHTNESS, Math.max(0, Math.round(n)))
const toVector = (c: RgbColor, rgbw = false): number[] =>
	rgbw ? [c.red, c.green, c.blue, c.white ?? 0] : [c.red, c.green, c.blue]
const fromVector = (v: readonly number[]): RgbColor => ({
	red: v[0] ?? 0,
	green: v[1] ?? 0,
	blue: v[2] ?? 0,
	...(v.length === 4 ? { white: v[3] ?? 0 } : {}),
})

/**
 * The fader channel for one setting on one controller. With OSC each action can pick its own target,
 * so a fade for one controller must not cancel another's; REST always talks to a single device.
 */
const channelFor = (
	prefix: string,
	host: Pick<FadeHost, 'controller' | 'resolveDeviceId'>,
	target: TargetOptions,
): string => prefix + (host.controller.kind === 'osc' ? (host.resolveDeviceId(target) ?? 'invalid') : 'device')

/**
 * Does the module-wide state describe the controller this action is aimed at? It describes the
 * connection's own controller, so an OSC action that overrides the target can't start a fade from it,
 * and its result must not be recorded into it. REST always talks to the connection's controller.
 */
export const stateApplies = (host: Pick<FadeHost, 'controller'>, target: TargetOptions): boolean =>
	host.controller.kind !== 'osc' || target.target === undefined || target.target === 'default'

/** Is this raw OSC path (the part after /v1/<device>/) one that changes the application mode? */
export const isModePath = (path: string): boolean => /^\/*application\/mode(?:\/|$)/.test(path.trim())

const wildcardPrefix = (id: string): string | null => (id.endsWith('*') ? id.slice(0, -1) : null)

/**
 * Do two OSC device IDs address any controller in common? A trailing `*` matches any ending (`*` is
 * everything, `TwPRO*` every PRO); anything else is one controller.
 */
export function targetsOverlap(a: string, b: string): boolean {
	const prefixA = wildcardPrefix(a)
	const prefixB = wildcardPrefix(b)
	if (prefixA !== null && prefixB !== null) return prefixA.startsWith(prefixB) || prefixB.startsWith(prefixA)
	if (prefixA !== null) return b.startsWith(prefixA)
	if (prefixB !== null) return a.startsWith(prefixB)
	return a === b
}

/**
 * Stop the running fades of one kind that a command aimed at `target` would collide with: every one
 * on REST (a single device), and over OSC those on controllers the target's device ID reaches. A
 * command that can't be addressed isn't sent, so it cancels nothing.
 */
function cancelFades(
	host: Pick<FadeHost, 'fader' | 'controller' | 'resolveDeviceId'>,
	prefix: string,
	target: TargetOptions,
): void {
	if (host.controller.kind !== 'osc') {
		host.fader.cancelWhere((channel) => channel.startsWith(prefix))
		return
	}
	const id = host.resolveDeviceId(target)
	if (id === null) return
	host.fader.cancelWhere((channel) => channel.startsWith(prefix) && targetsOverlap(channel.slice(prefix.length), id))
}

/**
 * May the module-wide state start a fade for this target? It describes the connection's own controller, so
 * not for an override. An OSC wildcard (`*`, `TwPRO*`) reaches whatever controllers it matches, which can be at
 * different levels or colors, so any that differ would jump at the first step. The exception is state read back
 * from the controller (`source: 'controller'`): that only happens for one controller's own IP, and OSC goes to
 * that same IP, so the wildcard reaches only that controller and the group it leads, which follow it. REST always
 * talks to the connection's single controller.
 */
const stateStartsFade = (host: FadeHost, target: TargetOptions): boolean => {
	if (!stateApplies(host, target)) return false
	if (host.controller.kind !== 'osc') return true
	const id = host.resolveDeviceId(target)
	if (id === null) return false
	return wildcardPrefix(id) === null || host.state.source === 'controller'
}

/** Stop running brightness fades on the controllers this command reaches (for example the filter toggle). */
export const cancelBrightnessFades = (
	host: Pick<FadeHost, 'fader' | 'controller' | 'resolveDeviceId'>,
	target: TargetOptions,
): void => cancelFades(host, BRIGHTNESS_PREFIX, target)

/**
 * Stop running color fades on the controllers this command reaches. Each color step (over OSC) switches
 * the controller to color mode, so a fade left running would undo Lights off, Play effect or Start playlist.
 */
export const cancelColorFades = (
	host: Pick<FadeHost, 'fader' | 'controller' | 'resolveDeviceId'>,
	target: TargetOptions,
): void => cancelFades(host, COLOR_PREFIX, target)

/**
 * Stop the fades that would undo Lights off: color fades everywhere, and brightness fades on retail Twinkly
 * lights, where a brightness step switches a light that is off back on (Pro ignores brightness while off).
 */
export const cancelFadesForOff = (
	host: Pick<FadeHost, 'fader' | 'controller' | 'resolveDeviceId' | 'state' | 'setState'>,
	target: TargetOptions,
): void => {
	cancelColorFades(host, target)
	if (!host.controller.zeroBrightnessIsOff) return
	// Keep the level the fade had reached: with no state read, the next fade starts from the assumed brightness
	const reached = host.fader.cancel(channelFor(BRIGHTNESS_PREFIX, host, target))?.[0]
	cancelBrightnessFades(host, target)
	if (reached !== undefined && stateApplies(host, target)) host.setState({ brightness: reached })
}

const timing = (host: FadeHost, fadeSeconds: number) => ({
	durationMs: fadeSeconds * MS_PER_SECOND,
	stepMs: FADE_STEP_MS[host.controller.kind],
})

/**
 * The level a fade starts from: the stored level, or full while the brightness filter is off
 * (the controller keeps the stored value but ignores it). Null when it isn't known.
 */
export function startBrightness(state: Pick<AssumedState, 'brightness' | 'brightnessFilter'>): number | null {
	return state.brightnessFilter === 'disabled' ? FULL_BRIGHTNESS : state.brightness
}

/** Where the brightness is now: the last step of a running fade, otherwise the stored level. */
const brightnessNow = (host: FadeHost, target: TargetOptions): number | null =>
	host.fader.current(channelFor(BRIGHTNESS_PREFIX, host, target))?.[0] ??
	(stateStartsFade(host, target) ? startBrightness(host.state) : null)

/** The color showing now: the last step of a running fade, otherwise the known solid color. */
const colorNow = (host: FadeHost, target: TargetOptions): RgbColor | null => {
	const running = host.fader.current(channelFor(COLOR_PREFIX, host, target))
	if (running) return fromVector(running)
	return stateStartsFade(host, target) && host.state.mode === 'color' ? host.state.color : null
}

/** What a light that treats brightness 0 as off is taken down to instead: the lowest real level, then off. */
const DARKEST_HELD_BRIGHTNESS = 1

/**
 * The mode patch for a brightness command that reaches a light. On retail lights a brightness step switches
 * a light that is off back on, but not to a known effect, so its mode becomes unknown until the next read.
 */
const wakePatch = (host: FadeHost): { mode: 'unknown' } | Record<string, never> =>
	host.state.mode === 'off' && host.controller.zeroBrightnessIsOff ? { mode: 'unknown' } : {}

/** What the light is left showing once it has gone dark: off, with no effect or playlist to report. */
const DARK_STATE = { mode: 'off', effect: '', effectName: '', playlistName: '', playlistUuid: '' } as const

/**
 * The level a brightness change really aims for, and whether the light is switched off once it gets there.
 * Retail Twinkly lights switch off at 0 and reset their stored level to full, which would snap a fade out
 * back to full at its last step. So a change to 0 there stops at 1% and then switches off, leaving the stored
 * level at 1% for the next fade in. Everything else sends the value as asked.
 */
const aimFor = (host: FadeHost, value: number): { level: number; thenOff: boolean } =>
	value <= 0 && host.controller.zeroBrightnessIsOff
		? { level: DARKEST_HELD_BRIGHTNESS, thenOff: true }
		: { level: value, thenOff: false }

/** Is there anything to fade between `from` and the aim? A light going dark is done once it is at 1% or below. */
const needsFade = (from: number, aim: { level: number; thenOff: boolean }): boolean =>
	aim.thenOff ? from > aim.level : from !== aim.level

/**
 * Will this brightness change run as a fade? False with no fade time, an unknown starting level, or
 * nothing to fade (already at the target), in which case one command is sent at once instead.
 */
export function brightnessFades(host: FadeHost, target: TargetOptions, fadeSeconds: number, value: number): boolean {
	const from = brightnessNow(host, target)
	return fadeSeconds > 0 && from !== null && needsFade(from, aimFor(host, value))
}

/** Will a relative brightness change by `delta` run as a fade? */
export function adjustFades(host: FadeHost, target: TargetOptions, fadeSeconds: number, delta: number): boolean {
	const from = brightnessNow(host, target)
	return from !== null && brightnessFades(host, target, fadeSeconds, clampPercent(from + delta))
}

/** Will this color change run as a fade? Only from a known solid color, and only to a different one. */
export function colorFades(host: FadeHost, target: TargetOptions, fadeSeconds: number, color: RgbColor): boolean {
	const from = colorNow(host, target)
	return fadeSeconds > 0 && from !== null && !sameColor(from, color)
}

const warnInstant = (host: FadeHost, what: string): void =>
	host.log('warn', `Fade skipped: ${what} is not known yet, so the change was sent instantly.`)

/**
 * Set an absolute brightness, fading from the current level when `fadeSeconds` is above 0. A fade
 * this replaces hands over where it got to, so the new one carries on from there instead of jumping.
 */
export async function setBrightness(
	host: FadeHost,
	target: TargetOptions,
	value: number,
	fadeSeconds: number,
): Promise<boolean> {
	const channel = channelFor(BRIGHTNESS_PREFIX, host, target)
	const interrupted = host.fader.cancel(channel)
	cancelFades(host, BRIGHTNESS_PREFIX, target) // fades on overlapping targets would compete with this command
	const aim = aimFor(host, value)
	const send = async (level: number): Promise<boolean> =>
		host.controller.brightness(target, { mode: 'enabled', type: 'A', value: level })
	const record = (): void => {
		if (!stateApplies(host, target)) return
		host.setState({
			brightness: aim.level,
			brightnessFilter: 'enabled',
			...(aim.thenOff ? DARK_STATE : wakePatch(host)),
		})
	}
	/** Switch off when the aim was to go dark, then record. */
	const finish = async (): Promise<boolean> => {
		if (aim.thenOff && !(await host.controller.off(target))) return false
		record()
		return true
	}

	const from = interrupted?.[0] ?? (stateStartsFade(host, target) ? startBrightness(host.state) : null)
	if (from !== null && fadeSeconds > 0 && needsFade(from, aim)) {
		const reached = await host.fader.run(channel, [from], [aim.level], timing(host, fadeSeconds), async (level) =>
			send(level[0] ?? aim.level),
		)
		return reached ? finish() : false
	}
	if (fadeSeconds > 0 && from === null) warnInstant(host, 'the current brightness')
	// Already dark: a brightness sent to a light that is off would switch it on, so only switch it off
	if (aim.thenOff && from !== null && from <= aim.level) return finish()
	// Also when there is nothing to fade: one command still switches the brightness filter on
	if (!aim.thenOff) return (await send(aim.level)) ? finish() : false
	// Going dark takes two commands. Claim the channel meanwhile, so a newer brightness command replaces this
	// one and the off that follows isn't sent after it
	const claim = host.fader.claim(channel, [aim.level])
	const sent = await send(aim.level)
	const stillCurrent = claim.isCurrent()
	claim.release()
	return sent && stillCurrent ? finish() : false
}

/**
 * Switch the brightness filter on or off. A fade running on the setting is stopped, and the level it had
 * reached is the one the light holds, so it is kept: switching the filter on sends that level, and the
 * assumed brightness follows it (with no state read it is all the next fade has to start from).
 */
export async function setBrightnessFilter(host: FadeHost, target: TargetOptions, enabled: boolean): Promise<boolean> {
	const reached = host.fader.current(channelFor(BRIGHTNESS_PREFIX, host, target))?.[0]
	cancelBrightnessFades(host, target)
	const mode = enabled ? 'enabled' : 'disabled'
	// A disabled filter takes no level, so the value is only used when enabling
	const value = enabled ? (reached ?? host.state.brightness ?? FULL_BRIGHTNESS) : FULL_BRIGHTNESS
	const sent = await host.controller.brightness(target, { mode, type: 'A', value })
	if (sent && stateApplies(host, target)) {
		host.setState({ brightnessFilter: mode, ...(reached === undefined ? {} : { brightness: reached }) })
	}
	return sent
}

/** Change brightness by `delta`. With a fade this becomes an absolute fade to the new level. */
export async function adjustBrightness(
	host: FadeHost,
	target: TargetOptions,
	delta: number,
	fadeSeconds: number,
): Promise<boolean> {
	const channel = channelFor(BRIGHTNESS_PREFIX, host, target)
	const from = brightnessNow(host, target)
	// A relative step to 0 would switch a retail light off and reset it to full, so it goes dark the same way
	const reachesZero = from !== null && host.controller.zeroBrightnessIsOff && clampPercent(from + delta) === 0
	if (from !== null && (fadeSeconds > 0 || reachesZero)) {
		return setBrightness(host, target, clampPercent(from + delta), fadeSeconds)
	}
	const interrupted = host.fader.cancel(channel)
	cancelFades(host, BRIGHTNESS_PREFIX, target)
	if (fadeSeconds > 0) warnInstant(host, 'the current brightness')
	const sent = await host.controller.brightness(target, { mode: 'enabled', type: 'R', value: delta })
	if (sent && stateApplies(host, target)) {
		const base = interrupted?.[0] ?? host.state.brightness
		host.setState({
			brightness: base === null ? null : clampPercent(base + delta),
			brightnessFilter: 'enabled',
			...wakePatch(host),
		})
	}
	return sent
}

/**
 * Show a solid color. A fade only runs when the lights are already showing a known solid color;
 * from anything else there is no color to start from, so the change is instant. A fade this replaces
 * hands over the color it reached.
 */
export async function setColor(
	host: FadeHost,
	target: TargetOptions,
	color: RgbColor,
	fadeSeconds: number,
): Promise<boolean> {
	const channel = channelFor(COLOR_PREFIX, host, target)
	const interrupted = host.fader.cancel(channel)
	cancelFades(host, COLOR_PREFIX, target)
	const send = async (c: RgbColor, alreadySolid: boolean): Promise<boolean> =>
		host.controller.color(target, c, { alreadySolid })
	const record = (): void => {
		if (stateApplies(host, target)) host.setState({ mode: 'color', color })
	}

	const from = interrupted ? fromVector(interrupted) : colorNow(host, target)
	if (from !== null && fadeSeconds > 0 && !sameColor(from, color)) {
		// The first step sets the color mode; the rest use the cheaper update, which keeps REST steps fast
		let firstStep = true
		const rgbw = from.white !== undefined || color.white !== undefined
		const reached = await host.fader.run(
			channel,
			toVector(from, rgbw),
			toVector(color, rgbw),
			timing(host, fadeSeconds),
			async (v) => {
				const alreadySolid = !firstStep
				firstStep = false
				return send(fromVector(v), alreadySolid)
			},
		)
		if (reached) record()
		return reached
	}
	if (fadeSeconds > 0 && from === null) warnInstant(host, 'the current color')
	const sent = await send(color, false)
	if (sent) record()
	return sent
}
