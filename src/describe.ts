import type { DiscoveredDevice } from './discovery.js'
import { TwinklyRestClient } from './rest.js'
import type { Gestalt } from './rest-parse.js'

/** Gestalt needs no login, so scans can ask each controller for its name, model and role. */
const GESTALT_TIMEOUT_MS = 1500

export interface DescribedDevice {
	device: DiscoveredDevice
	gestalt: Gestalt | null
	error: string
}

/** Fetch gestalt for every Twinkly device in parallel; failures are reported per device, never thrown. */
export async function describeControllers(devices: readonly DiscoveredDevice[]): Promise<DescribedDevice[]> {
	return Promise.all(
		devices.map(async (device): Promise<DescribedDevice> => {
			if (device.family === 'unknown') return { device, gestalt: null, error: '' }
			try {
				const client = new TwinklyRestClient(device.address, { family: device.family, timeoutMs: GESTALT_TIMEOUT_MS })
				const gestalt = await client.gestalt()
				return { device, gestalt, error: '' }
			} catch (e) {
				return { device, gestalt: null, error: e instanceof Error ? e.message : String(e) }
			}
		}),
	)
}

const yesNo = (v: boolean | null): string => (v === null ? '?' : v ? 'on' : 'off')

/** `1500 lights (3 bytes each, 25 fps)`, with only the parts the controller reported. Empty if none were. */
function lightsNote(g: Gestalt): string {
	const details = [
		g.bytesPerLed === null ? '' : `${g.bytesPerLed} bytes each`,
		g.frameRate === null ? '' : `${g.frameRate} fps`,
	].filter(Boolean)
	const count = g.ledCount === null ? '' : `${g.ledCount} lights`
	if (!count) return details.join(', ')
	return details.length > 0 ? `${count} (${details.join(', ')})` : count
}

/** One log line per controller, e.g. `"Yard Christmas Tree Back" TWPRO1500ETHP, group master, 1500 lights, OSC on, Art-Net off` */
export function describeLine(g: Gestalt): string {
	const role = g.groupRole === 'none' ? 'not in a group' : `group ${g.groupRole}`
	const leds = g.ledProfile && g.ledProfile !== 'RGB' ? `, ${g.ledProfile} LEDs` : ''
	const lights = lightsNote(g)
	return `"${g.deviceName}" ${g.productCode || '?'}, ${role}${lights ? `, ${lights}` : ''}${leds}, OSC ${yesNo(g.oscEnabled)}, Art-Net ${yesNo(g.artnetEnabled)}`
}

/** What a color means on LEDs that are not plain RGB. Empty for RGB and when the type is unknown. */
export function ledProfileNote(g: Gestalt): string {
	if (g.ledProfile === 'AWW') {
		return 'This controller has AWW LEDs: color values drive amber (red), warm white (green) and cool white (blue), not RGB'
	}
	if (g.ledProfile === 'RGBW') {
		return 'This controller has RGBW LEDs: retail REST supports a separate white channel (experimental); Pro and OSC send RGB only'
	}
	return ''
}
