import { clampByte, rgbFromNumber, sameColor } from './color.js'
import type ModuleInstance from './main.js'
import type { MovieInfo, PlaylistInfo } from './rest-parse.js'
import type { AssumedState } from './state.js'

export type FeedbacksSchema = {
	mode_is: {
		type: 'boolean'
		options: { mode: string }
	}
	effect_is: {
		type: 'boolean'
		options: { effect: string }
	}
	brightness_is: {
		type: 'boolean'
		options: { value: number }
	}
	playlist_is: {
		type: 'boolean'
		options: { index: number }
	}
	color_is: {
		type: 'boolean'
		options: { color: number; white: number }
	}
}

/**
 * Is the playlist at `index` the one playing? Matched by UUID, so two playlists with the same name are
 * told apart; by name only when the UUID isn't known (e.g. right after a command, before state is read).
 */
export function playlistMatches(
	state: Pick<AssumedState, 'mode' | 'playlistName' | 'playlistUuid'>,
	playlists: readonly PlaylistInfo[],
	index: number,
): boolean {
	const wanted = playlists.find((p) => p.index === index)
	if (state.mode !== 'playlist' || !wanted) return false
	if (state.playlistUuid) return wanted.uuid.toLowerCase() === state.playlistUuid.toLowerCase()
	return wanted.name === state.playlistName
}

/**
 * Is this the effect that is playing? `want` is a handle, UUID or name. The state keeps the handle when the
 * effect is in the list, so a UUID is looked up in the list to get its handle.
 */
export function effectMatches(
	state: Pick<AssumedState, 'mode' | 'source' | 'effect' | 'effectName'>,
	movies: readonly MovieInfo[],
	want: string,
): boolean {
	const wanted = want.trim().toLowerCase()
	const playing = state.mode === 'movie' || (state.mode === 'playlist' && state.source === 'controller')
	if (!playing || wanted === '') return false
	if (state.effect.toLowerCase() === wanted || state.effectName.toLowerCase() === wanted) return true
	const byUuid = movies.find((m) => m.uuid.toLowerCase() === wanted)
	return byUuid !== undefined && state.effect === String(byUuid.handle)
}

export function UpdateFeedbacks(self: ModuleInstance): void {
	self.setFeedbackDefinitions({
		mode_is: {
			name: 'Mode matches',
			description:
				'True if the controller is in this mode. Read from the controller when state reading is on; otherwise the last mode Companion sent.',
			type: 'boolean',
			defaultStyle: { bgcolor: 0x006600, color: 0xffffff },
			options: [
				{
					id: 'mode',
					type: 'dropdown',
					label: 'Mode',
					default: 'movie',
					choices: [
						{ id: 'off', label: 'Off' },
						{ id: 'movie', label: 'Movie (effect)' },
						{ id: 'playlist', label: 'Playlist' },
						{ id: 'effect', label: 'Built-in effect (Twinkly)' },
						{ id: 'color', label: 'Solid color' },
					],
				},
			],
			callback: (feedback) => self.state.mode === feedback.options.mode,
		},
		effect_is: {
			name: 'Effect matches',
			description:
				'True if this effect is playing (handle, UUID or name; includes effects played by a playlist when state reading is on).',
			type: 'boolean',
			defaultStyle: { bgcolor: 0x006600, color: 0xffffff },
			options: [
				{ id: 'effect', type: 'textinput', label: 'Effect handle, UUID or name', default: '0', useVariables: true },
			],
			callback: (feedback) => effectMatches(self.state, self.content?.movies ?? [], String(feedback.options.effect)),
		},
		playlist_is: {
			name: 'Playlist matches',
			description:
				'True if this playlist is playing (by index, 0 = first). Needs a controller IP, because the playlist is identified by name.',
			type: 'boolean',
			defaultStyle: { bgcolor: 0x006600, color: 0xffffff },
			options: [{ id: 'index', type: 'number', label: 'Playlist index', default: 0, min: 0, max: 255 }],
			callback: (feedback) =>
				playlistMatches(self.state, self.content?.playlists ?? [], Number(feedback.options.index)),
		},
		brightness_is: {
			name: 'Brightness matches',
			description: 'True if the brightness equals this value (read from the controller when state reading is on).',
			type: 'boolean',
			defaultStyle: { bgcolor: 0x006600, color: 0xffffff },
			options: [{ id: 'value', type: 'number', label: 'Brightness (%)', default: 100, min: 0, max: 100 }],
			callback: (feedback) => self.state.brightness === feedback.options.value,
		},
		color_is: {
			name: 'Color matches',
			description:
				'True if the lights are showing this solid color (read from the controller when state reading is on; otherwise the last color Companion sent).',
			type: 'boolean',
			defaultStyle: { bgcolor: 0x006600, color: 0xffffff },
			options: [
				{ id: 'color', type: 'colorpicker', label: 'Color', default: 0xff0000, returnType: 'number' },
				{
					id: 'white',
					type: 'number',
					label: 'White LED (retail RGBW REST only)',
					default: 0,
					min: 0,
					max: 255,
					clampValues: true,
				},
			],
			callback: (feedback) => {
				const rgb = rgbFromNumber(Number(feedback.options.color))
				const wanted =
					self.deviceFamily === 'consumer' && self.device?.ledProfile === 'RGBW'
						? { ...rgb, white: clampByte(Number(feedback.options.white) || 0) }
						: rgb
				return self.state.mode === 'color' && sameColor(self.state.color, wanted)
			},
		},
	})
}
