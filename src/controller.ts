import { colorHex, type RgbColor } from './color.js'
import { oscInt, oscString, type OscArg } from './osc.js'
import type { BrightnessCommand, TwinklyRestClient } from './rest.js'
import type { MovieInfo, PlaylistInfo } from './rest-parse.js'

/** Per-action target override (OSC only; REST always talks to the configured controller IP). */
export type TargetOptions = { target?: string; productType?: string; mac?: string }

export type EffectSelector = { handle: number } | { uuid: string }

export interface ColorOptions {
	/** The lights already show a solid color, so a cheaper call can change it (used by fade steps) */
	alreadySolid?: boolean
}

/** Can commands to this controller go anywhere? False for the stand-in that refuses all of them. */
export const canControl = (controller: Controller): boolean => !(controller instanceof UnavailableController)

/** The commands every control method supports. Each returns true if the command was sent. */
export interface Controller {
	readonly kind: 'osc' | 'rest'
	/**
	 * Does a brightness of 0 switch the light off (and reset its stored brightness to full) instead of just
	 * making it dark? True for retail Twinkly lights (Line, Squares); a Pro controller stays on at 0.
	 */
	readonly zeroBrightnessIsOff: boolean
	off(target: TargetOptions): Promise<boolean>
	movie(target: TargetOptions, effect: EffectSelector): Promise<boolean>
	playlist(target: TargetOptions, index: number): Promise<boolean>
	brightness(target: TargetOptions, command: BrightnessCommand): Promise<boolean>
	/** Show a solid color */
	color(target: TargetOptions, color: RgbColor, options?: ColorOptions): Promise<boolean>
	/** Consumer lights only */
	builtinEffect(target: TargetOptions, index: number): Promise<boolean>
}

export interface OscHost {
	resolveDeviceId(target: TargetOptions): string | null
	sendCommand(id: string | null, path: string, args: OscArg[]): boolean
}

export class OscController implements Controller {
	readonly kind = 'osc'
	readonly zeroBrightnessIsOff = false
	constructor(
		private readonly host: OscHost,
		private readonly log: Logger,
	) {}

	private async send(target: TargetOptions, path: string, args: OscArg[]): Promise<boolean> {
		return Promise.resolve(this.host.sendCommand(this.host.resolveDeviceId(target), path, args))
	}

	async off(target: TargetOptions): Promise<boolean> {
		return this.send(target, 'application/mode', [oscString('off')])
	}

	async movie(target: TargetOptions, effect: EffectSelector): Promise<boolean> {
		const arg = 'uuid' in effect ? oscString(effect.uuid) : oscInt(effect.handle)
		return this.send(target, 'application/mode', [oscString('movie'), arg])
	}

	async playlist(target: TargetOptions, index: number): Promise<boolean> {
		return this.send(target, 'application/mode', [oscString('playlist'), oscInt(index)])
	}

	async brightness(target: TargetOptions, c: BrightnessCommand): Promise<boolean> {
		// Twinkly's "Third-party Controls" guide: `disabled` takes no further arguments.
		const args = c.mode === 'disabled' ? [oscString(c.mode)] : [oscString(c.mode), oscString(c.type), oscInt(c.value)]
		return this.send(target, 'led/out/brightness', args)
	}

	async color(target: TargetOptions, c: RgbColor): Promise<boolean> {
		// Verified on PRO firmware 4.1.0: three ints 0-255 in R, G, B order. A bare "color" is ignored.
		return this.send(target, 'application/mode', [oscString('color'), oscInt(c.red), oscInt(c.green), oscInt(c.blue)])
	}

	async builtinEffect(): Promise<boolean> {
		this.log(
			'warn',
			'Built-in effects are a Twinkly feature (not Twinkly Pro); use the REST control method with a Twinkly light',
		)
		return false
	}
}

export type Logger = (level: 'info' | 'warn' | 'error' | 'debug', message: string) => void

/** Used while the controller can't take commands (still connecting, wrong method for the device...). */
export class UnavailableController implements Controller {
	readonly kind = 'rest'
	readonly zeroBrightnessIsOff = false
	constructor(
		private readonly reason: () => string,
		private readonly log: Logger,
	) {}

	private async refuse(): Promise<boolean> {
		this.log('warn', `Not sent: ${this.reason()}`)
		return false
	}

	async off(): Promise<boolean> {
		return this.refuse()
	}
	async movie(): Promise<boolean> {
		return this.refuse()
	}
	async playlist(): Promise<boolean> {
		return this.refuse()
	}
	async brightness(): Promise<boolean> {
		return this.refuse()
	}
	async color(): Promise<boolean> {
		return this.refuse()
	}
	async builtinEffect(): Promise<boolean> {
		return this.refuse()
	}
}

/**
 * Lists of installed effects and playlists, fetched from the controller and refreshed on demand.
 * Needed because Pro's REST API selects content by UUID only, and for names in dropdowns and presets.
 */
export class ContentCache {
	movies: MovieInfo[] = []
	playlists: PlaylistInfo[] = []
	/** Consumer lights only */
	builtinEffects = 0
	/**
	 * Whether the last refresh got an answer from the device (empty lists count). The built-in effect
	 * count doesn't: on Pro it is 0 without asking the device.
	 */
	reachable = false
	constructor(private readonly client: TwinklyRestClient) {}

	/**
	 * Re-read both lists, keeping whichever one loads if the other fails.
	 * Throws only when both fail, so a missing playlist endpoint can't break the effect list.
	 */
	async refresh(): Promise<void> {
		const [movies, playlists, builtin] = await Promise.allSettled([
			this.client.getMovies(),
			this.client.getPlaylists(),
			this.client.getBuiltinEffectCount(),
		])
		if (movies.status === 'fulfilled') this.movies = movies.value
		if (playlists.status === 'fulfilled') this.playlists = playlists.value
		if (builtin.status === 'fulfilled') this.builtinEffects = builtin.value
		this.reachable = movies.status === 'fulfilled' || playlists.status === 'fulfilled'
		if (!this.reachable) throw movies.status === 'rejected' ? movies.reason : new Error('no reply')
	}

	/** Changes when the effect list changes, so dropdowns are only rebuilt when needed. */
	get moviesKey(): string {
		const movies = this.movies.map((m) => `${m.handle}:${m.uuid}:${m.name}`).join('|')
		const playlists = this.playlists.map((p) => `${p.index}:${p.uuid}:${p.name}`).join('|')
		return `${movies}#${playlists}#${this.builtinEffects}`
	}

	/** Look up with the cached list, refreshing once if the entry is missing (content may have changed). */
	async find<T>(pick: (cache: ContentCache) => T | undefined): Promise<T | undefined> {
		const hit = pick(this)
		if (hit !== undefined) return hit
		await this.refresh()
		return pick(this)
	}
}

export class RestController implements Controller {
	readonly kind = 'rest'
	/** Verified on a Twinkly Line and Squares: brightness 0 switches them off and resets the stored level to 100. */
	readonly zeroBrightnessIsOff: boolean
	constructor(
		private readonly client: TwinklyRestClient,
		private readonly content: ContentCache,
		private readonly log: Logger,
		private readonly onSent: () => void,
	) {
		this.zeroBrightnessIsOff = client.family === 'consumer'
	}

	/** Tail of the queue of commands to this controller */
	private tail: Promise<void> = Promise.resolve()

	/**
	 * Run commands to this controller one at a time. A Twinkly light's color change is two requests, and
	 * cancelling a fade can't recall one already in flight, so a later Lights off has to wait its turn
	 * instead of landing in between (or before) them.
	 */
	private async inTurn<T>(task: () => Promise<T>): Promise<T> {
		const previous = this.tail
		let release: () => void = () => {}
		this.tail = new Promise<void>((resolve) => {
			release = resolve
		})
		await previous
		try {
			return await task()
		} finally {
			release()
		}
	}

	/** Run a command in its turn. A command that returns `false` found nothing to send (and has said why). */
	private async run(what: string, command: () => Promise<void | false>): Promise<boolean> {
		try {
			this.log('debug', `REST -> ${this.client.host}: ${what}`)
			if ((await this.inTurn(command)) === false) return false
			this.onSent()
			return true
		} catch (e) {
			this.log('error', `${what} failed: ${e instanceof Error ? e.message : String(e)}`)
			return false
		}
	}

	async off(): Promise<boolean> {
		return this.run('Lights off', async () => this.client.off())
	}

	async movie(_target: TargetOptions, effect: EffectSelector): Promise<boolean> {
		// Consumer lights accept a handle directly; Pro needs it mapped to a UUID first
		if ('uuid' in effect || this.client.selectsByHandle) {
			const label = 'uuid' in effect ? effect.uuid : `handle ${effect.handle}`
			return this.run(`Play effect ${label}`, async () => this.client.playMovie(effect))
		}
		// Look the effect up in its turn: a refresh of the list can take a while, and a command sent meanwhile
		// (such as Lights off) must not overtake this one
		return this.run(`Play effect handle ${effect.handle}`, async () => {
			let uuid: string | undefined
			try {
				uuid = (await this.content.find((c) => c.movies.find((m) => m.handle === effect.handle)))?.uuid
			} catch (e) {
				this.log('error', `Play effect: could not read the effect list: ${String(e)}`)
				return false
			}
			if (!uuid) {
				this.log('warn', `Play effect: no effect with handle ${effect.handle} on the controller`)
				return false
			}
			return this.client.playMovie({ uuid })
		})
	}

	async playlist(_target: TargetOptions, index: number): Promise<boolean> {
		// Looked up in its turn, like the effect handle above
		return this.run(`Start playlist ${index}`, async () => {
			let playlist: PlaylistInfo | undefined
			try {
				playlist = await this.content.find((c) => c.playlists.find((p) => p.index === index))
			} catch (e) {
				this.log('error', `Start playlist: could not read the playlist list: ${String(e)}`)
				return false
			}
			if (!playlist) {
				this.log('warn', `Start playlist: no playlist at index ${index} on the controller`)
				return false
			}
			return this.client.startPlaylist(playlist)
		})
	}

	async brightness(_target: TargetOptions, command: BrightnessCommand): Promise<boolean> {
		return this.run(`Brightness ${command.mode} ${command.type} ${command.value}`, async () =>
			this.client.setBrightness(command),
		)
	}

	async color(_target: TargetOptions, c: RgbColor, options?: ColorOptions): Promise<boolean> {
		const label = colorHex(c) + (this.client.supportsRgbw ? ` W${c.white ?? 0}` : '')
		if (options?.alreadySolid) {
			return this.run(`Color ${label} (update)`, async () => this.client.updateColor(c))
		}
		return this.run(`Color ${label}`, async () => this.client.setColor(c))
	}

	async builtinEffect(_target: TargetOptions, index: number): Promise<boolean> {
		if (this.client.family === 'pro') {
			this.log('warn', 'Built-in effects are a Twinkly feature; this controller is Twinkly Pro')
			return false
		}
		return this.run(`Play built-in effect ${index}`, async () => this.client.playBuiltinEffect(index))
	}
}
