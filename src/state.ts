import { colorHex, type RgbColor } from './color.js'
import type { BrightnessInfo, ControllerMode, ModeInfo, MovieInfo } from './rest-parse.js'

export type AppMode = ControllerMode

/**
 * What Companion believes the controller is doing. With OSC only, this is what we last *told* it
 * (`source: 'assumed'`). When REST polling is on, it is replaced by what the controller reports
 * (`source: 'controller'`).
 */
export interface AssumedState {
	source: 'assumed' | 'controller'
	mode: AppMode
	/** Handle number as text when known, otherwise the effect UUID */
	effect: string
	effectName: string
	playlistName: string
	/** Identifies the playlist even when two share a name ('' when unknown) */
	playlistUuid: string
	brightness: number | null
	brightnessFilter: 'unknown' | 'enabled' | 'disabled'
	/** The solid color shown; null unless in color mode with a known color */
	color: RgbColor | null
}

export const initialState = (): AssumedState => ({
	source: 'assumed',
	mode: 'unknown',
	effect: '',
	effectName: '',
	playlistName: '',
	playlistUuid: '',
	brightness: null,
	brightnessFilter: 'unknown',
	color: null,
})

/**
 * The `color` variable: RRGGBB while in color mode, empty otherwise. Checking the mode matters because
 * a command that only records the mode (Lights off, Play effect...) leaves an old color in the state.
 */
export const colorVariable = (state: Pick<AssumedState, 'mode' | 'color'>): string =>
	state.mode === 'color' && state.color !== null ? colorHex(state.color) : ''

/**
 * Some lights report the movie they play by name only. The name identifies it when exactly one effect in the
 * list has it; with two of the same name there is no telling which is playing.
 */
function movieByName(name: string, movies: MovieInfo[]): MovieInfo | undefined {
	const wanted = name.trim().toLowerCase()
	if (!wanted) return undefined
	const matches = movies.filter((m) => m.name.trim().toLowerCase() === wanted)
	return matches.length === 1 ? matches[0] : undefined
}

/** Build state from a REST poll. The effect is reported by UUID; map it to a handle when the list has it. */
export function stateFromController(mode: ModeInfo, brightness: BrightnessInfo, movies: MovieInfo[]): AssumedState {
	const uuid = mode.effectUuid.toLowerCase()
	const movie = uuid ? movies.find((m) => m.uuid.toLowerCase() === uuid) : movieByName(mode.effectName, movies)
	return {
		source: 'controller',
		mode: mode.mode,
		effect: movie ? String(movie.handle) : mode.effectUuid,
		effectName: mode.effectName,
		playlistName: mode.playlistName,
		playlistUuid: mode.playlistUuid,
		brightness: brightness.value,
		brightnessFilter: brightness.filter,
		color: mode.color ?? null,
	}
}
