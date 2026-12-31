## Twinkly Lights

Controls **Twinkly Pro** controllers (PRO, MAX, PLUS, Lightwall) and **Twinkly** lights.

- Twinkly Pro: over OSC (documented at https://help.twinklypro.com/guides/osc/) or over the controller's local REST API (verified on PRO firmware 4.1.0; see the API references under Notes and limits).
- Twinkly: over the light's local REST API only (verified on firmware 2.11.0, a TWQ064STW Squares and a TWL100STW Line). Twinkly lights have no OSC.

The module detects the device type itself when the address is a device IP. You can also set it by hand with **Device type**.

### Twinkly lights

- Use **Control method: REST** with the light's IP. Each light needs its own connection.
- **Play effect** plays an effect uploaded to the light, chosen by name from the list, or by handle or UUID.
- **Start playlist** starts the light's playlist. Twinkly lights have only one, so the index is always 0.
- **Play built-in effect** plays one of the effects built into the light. The log says how many there are when the connection starts.
- Brightness, state reading, and the effect and playlist presets work the same as for Pro.

### Choosing a control method

|                              | OSC                                             | REST                                              |
| ---------------------------- | ----------------------------------------------- | ------------------------------------------------- |
| Address                      | a controller IP, or a broadcast address         | one controller's IP (for a group, the **master**) |
| Several controllers at once  | yes, with broadcast and wildcard targets        | no, one connection per controller or group        |
| Off, effects, playlists      | yes                                             | yes                                               |
| Brightness                   | ignored by the controller on PRO firmware 4.1.0 | yes                                               |
| Documentation                | Twinkly Pro OSC guide                           | Twinkly API references (see Notes and limits)     |
| Needs OSC enabled in the app | yes                                             | no                                                |

Whichever method you choose, the module can **read the real state** from the controller (see below) when the address is a controller IP.

### Before you start

1. For OSC: in the Twinkly Pro app, **Devices > your Object > Object Information > Device Information > Advanced Configuration > OTHER**, enable **OSC**, then save and confirm. OSC is off by default.
2. The controller must be configured, linked to your account, and have your effects installed.
3. Companion and the controller must be on the same LAN. Give controllers a static IP or a DHCP reservation.

### Configuration

- **Discovered device**: the Twinkly objects on your network: each group (listed under its master controller, with its members) and each standalone device. Group members aren't listed separately, because they may ignore commands sent to them directly. One is shown only if its group's master wasn't found. Choose an object and save, and the module fills in the IP, the device type and (for Pro) the OSC target. Twinkly lights are also switched to REST. Entries use the master controller's name, because the object's own name isn't available from the device. The connection remembers the device itself, not its IP, so it follows the device if DHCP gives it a new address. The list comes from a scan when the connection starts and every 5 minutes, or from the **Rescan network** action. If the list is empty, close and reopen the connection's settings after a few seconds. Choose **Enter the address manually** to type the settings yourself.
- **Control method**: OSC or REST.
- **Address**: shown only when no discovered device is chosen. It lists only the addresses that work with the chosen control method, and you can also type one.
  - With **REST** it's **Device IP**: one entry per object (a group's master, or a standalone device).
  - With **OSC** it's **Controller IP or broadcast address**: Twinkly Pro objects, plus your network's broadcast address and `255.255.255.255` to reach every Twinkly Pro at once. Twinkly lights aren't offered, because they have no OSC.
- **OSC port** (OSC only): `9000`.
- **Read state from controller every (seconds)**: default 2, and 0 turns it off. Needs a controller IP.
- **Log every command sent**: writes each OSC message or REST command to the connection log.
- **Default target** (OSC only):
  - All controllers (`*`)
  - All PRO / MAX (`TwPRO*`)
  - All PLUS / Lightwall (`TwPLUS*`)
  - A specific controller: product type plus its MAC address (Device Information in the app), giving an ID like `TwPRO304950a030ec`.

With OSC, every action can override the default target. With REST, commands always go to the configured controller.

### Actions

- **Lights off**, **Play effect**, **Start playlist**
- **Set brightness** (absolute 0-100), **Adjust brightness** (relative -100..100), **Brightness filter on/off**
- **Set color**: show a solid color (Twinkly Pro). Brightness and color changes can be **faded**; see below.
- **Set white color temperature (Kelvin)**: show white from 2000 K (warm candlelight) to 6500 K (daylight); see below.
- **Send raw OSC** to `/v1/<device_id>/<path>`. This works in either mode.
- **Rescan network for controllers**: refreshes the discovered list and logs each controller's details; see below.

**Play effect** can pick the effect by:

- **Name**, from a list read from the controller. This needs a controller IP. The list refreshes about once a minute.
- **Handle**: in the Twinkly Pro app, press and hold the effect on the device's **Controls** tab. The popup shows `ID:[#] [Name]` and the UUID. The ID is the handle, starting at 0 in list order.
- **UUID**, in upper or lower case.

**Start playlist** takes the playlist's index, with 0 as the first playlist. A handle, UUID or playlist index that doesn't exist is ignored, and the current content keeps playing.

**Brightness over OSC** goes to `led/out/brightness`, as in Twinkly's "Third-party Controls" guide. Absolute and relative changes and the on/off filter were verified on PRO firmware 4.1.0.

**Set color** shows a solid color, chosen with Companion's color picker (or an expression). OSC sends `application/mode color R G B` (three integers, 0-255) and REST posts `application/mode` with the color inside `color_config`. Both were verified on PRO firmware 4.1.0. Twinkly's guide lists a `color` mode but gives no arguments for it, so this form was found by testing; a bare `color` does nothing. On Twinkly lights (REST only) it posts `led/color` and then switches `led/mode` to `color`. That was verified on Twinkly Squares (firmware 2.11.0) but not yet on other models such as the Line. With state reading on, the `mode` variable shows `color` and the `color` variable shows the color as `RRGGBB`. The **Color matches** feedback and the **Colors** presets use it.

**Set white color temperature (Kelvin)** works out how white light of that temperature looks, tunes it for Twinkly pixels (the same curve as the by-eye **Warm white** preset) and sends it exactly like Set color, so it can fade and the **Color matches** feedback sees it. It is an approximation: adjust by eye. On retail RGBW REST, enable **Use dedicated white LED** to move the shared RGB component to the white emitter. This is experimental and must be checked by eye because the white emitter is not calibrated. Leave it unchecked for the existing RGB-only approximation. On AWW strings it crossfades from amber (2000 K) through warm white (2700 K) to cool white (6500 K), driving only the two neighbouring LEDs and keeping the total light as bright as a single LED at full strength. This was checked by eye on a Twinkly Pro with AWW LEDs.

**Fades:** Set brightness, Adjust brightness, Set color and Set white color temperature have a **Fade time** in seconds (0 is instant). The controller has no fade command, so Companion sends small steps: about 20 a second with OSC and 8 a second with REST. Verified on PRO firmware 4.1.0 with both trees of a group.

- A fade needs a known starting point: the current brightness (state reading on, or a level you set earlier), or for color, lights already showing a solid color. If it isn't known, the change is sent instantly and the log says so.
- With the brightness filter off, a fade starts from 100%.
- **Adjust brightness** with a fade becomes a fade to the new absolute level.
- On Twinkly lights (not Pro), brightness 0 switches the light off and resets its stored brightness to 100%, which made a fade out snap back to full at its last step (checked on a Line and Squares). So a change to 0 there stops at 1%, then sends the off command, and leaves the stored brightness at 1%. A fade in from there sets the brightness first, which switches the light back on at 1%, and then steps up. Pro doesn't need this: at 0 it stays on and dark.
- A fade runs in the background, so the button's other actions don't wait for it. A new brightness or color command cancels a running fade on that setting, and the new command carries on from where the fade got to instead of jumping back. The brightness filter action cancels brightness fades. On Twinkly lights (not Pro), Lights off cancels brightness fades too, because a brightness step switches a light that is off back on. Lights off, Play effect, Start playlist, the built-in effect action and a Send raw OSC message to `application/mode` cancel color fades, so a fade can't undo them. They cancel only the fades on controllers the command reaches: over OSC a wildcard target such as `*` or `TwPRO*` reaches every matching controller, while a specific device leaves fades on the others running. Changing the connection settings cancels every running fade. Fades for different controllers (OSC targets) run independently. A fade starts from the state of the connection's own controller, so over OSC it needs a target that state describes. That works for the default target, including a wildcard (`*` or `TwPRO*`) when the address is one controller's IP with state reading on: OSC goes to that IP, so a wildcard reaches only that controller and the group it leads, which follow it (checked on a master and slave). The starting point is the last state read from the controller, so it can be up to one poll interval old. It doesn't work for an action that overrides the target, or for a wildcard when the state is only assumed, for example with a broadcast address, because the controllers it reaches can be at different levels or colors. Those changes are sent instantly instead, and the log says so. REST isn't affected. Such an action doesn't change the variables or feedbacks either, because they describe the connection's controller. REST commands to a controller also run one at a time, so a later action such as Lights off can't land in the middle of a color change.
- Fades on Twinkly lights (not Pro) look steppy: the lights take about 90 ms to answer a color update and sometimes stall for up to half a second, so some steps are skipped. Twinkly Pro answers in about 30 ms.
- OSC fades are a little smoother than REST fades, because REST handles fewer requests a second. A REST color fade sets the color with its first step and then uses a faster call for the rest.
- A color fade doesn't change brightness, and a brightness fade doesn't change color.

### State: read back or assumed

When the address is a controller IP and state reading is on, the module asks the controller every few seconds what it is doing. It reads the mode, the effect (including the one a playlist is currently on), the playlist and the brightness. Variables and feedbacks then match the real lights, including changes made in the app. For a group, use the master's IP, because other group members don't report the group's state.

Without state reading, for example with a broadcast address, the module can only show what it **last sent**. OSC gets no replies. The `state_source` variable shows `controller` or `assumed`.

Variables: `mode`, `effect` (handle), `effect_name`, `playlist_name`, `brightness`, `brightness_filter`, `color`, `white`, `state_source`, `target`, `device_name`, `device_type`, `led_profile`.

### LED types: RGB, AWW and RGBW

Twinkly Pro and Twinkly lights report which kind of LED strings they have (`led_profile` in their device information), and the module shows it in the `led_profile` variable and in the scan log. Most strings are **RGB**; the Twinkly Line and Squares both report RGB.

**AWW** strings (amber, warm white and cool white) take the same three color values as RGB, so **Set color** works as usual, but each channel drives a different LED: **red is amber, green is warm white and blue is cool white**. This was checked on a Twinkly Pro with AWW LEDs. The **AWW colors** presets (Amber, Warm white, Neutral white, Cool white) use that mapping, and the module logs a note when it connects to an AWW controller. The preset list follows the controller the module is connected to: an AWW controller shows only the **AWW colors** presets, and an RGB controller (or Twinkly lights) shows only the regular **Colors** presets, which are tuned for RGB strings and would light the wrong LEDs on AWW ones. Both sets are shown until the controller is known (for example with a broadcast address or before its first reply), for a Twinkly light that reports AWW (the mapping was only checked on a Twinkly Pro), and for any LED type the module doesn't recognise. The set follows the module's own controller, so a button can still target another one with the action's target option, and the colors then mean whatever that controller's LEDs make of them.

**RGBW** retail lights using REST support a separate 0–255 white LED value in **Set color** (default 0); ordinary RGB presets explicitly clear it. The white channel is included in fades, **Color matches** feedback, and the `white` variable (0–255, empty when unknown); it is read from `led/color` in solid color mode. The existing `color` variable remains raw RRGGBB. The fourth channel is based on [a hardware test on an RGBW Icicle](https://github.com/home-assistant/core/issues/83570) and is not yet verified on hardware with this module. Pro and OSC still send RGB only.

### Controller IPs and groups

- Give controllers a static IP or a DHCP reservation, and don't change it after programming buttons (Twinkly's network guide makes the same recommendation).
- For Group Objects, send commands to the Group's **master** controller, which coordinates the others. Verified on PRO with OSC (`*` and the master's own device ID) and with REST, including brightness.
- OSC broadcast (`255.255.255.255` or the subnet broadcast address) with target `*` reaches every Pro controller on the subnet, not just one group. A specific device ID is still honoured over broadcast, and other controllers ignore it. On a computer with a VPN, `255.255.255.255` can sometimes fail to send. The subnet broadcast address is more reliable.
- Broadcast needs the network to allow it within the subnet. Guest Wi-Fi, client isolation, VLANs and firewalls can block it; UDP port 9000 must be open.

### Discovery

Twinkly doesn't document discovery, but Pro controllers answer the same UDP broadcast probe (port 5555) as Twinkly lights. The **Rescan network for controllers** action broadcasts it on every network interface and also sends it to each address in those networks' private subnets (up to a /22), for setups where broadcasts don't get through, such as Companion in a container or on a separate VLAN, refreshes the **Discovered device** list and writes the replies to the module log. For each Pro controller it also reads the controller's name as set in the app, its model, its group role (master, slave, or not in a group), how many lights it drives (with bytes per light and frame rate where the controller reports them), and whether OSC and Art-Net are on. This step needs no login.

- Twinkly Pro controllers reply with a name like `TwPRO_a00f6c`. The suffix is the last 3 bytes of the controller's MAC address. The log shows a **suggested device ID** (e.g. `TwPRO304950a00f6c`). The `304950` prefix comes from Twinkly's OSC guide and was confirmed on three PRO controllers (TWPRO1500ETHP). Other models may differ, so check the suggestion against the MAC in the Twinkly Pro app before relying on it.
- Twinkly lights (`Twinkly_XXXXXX`) also reply. They have no OSC; use them with the REST control method.
- Scanning only finds controllers on subnets that Companion's machine has a network interface on, and only where the probe can reach the controllers: the sweep covers private subnets up to a /22, so a larger network still relies on broadcast.

The scan was verified on PRO controllers only. You don't need it to use the module: use the controller IP or a broadcast address with a wildcard target.

### Notes and limits

- The REST API is described in Twinkly's API reference (https://ledworks.atlassian.net/wiki/spaces/TWPUB/pages/1662222337/Twinkly+Runtime+API+Reference, for its cloud form) and in the community's xled-docs (https://xled-docs.readthedocs.io, for the local `/xled/` endpoints, which describe `/xled/v1/`). Twinkly Pro uses `/xled/v2/`, verified on TWPRO1500ETHP with firmware 4.1.0. A firmware update could change it; if REST stops working on Twinkly Pro, switch to OSC.
- REST logs in to the controller the same way the Twinkly API does. In testing, the Twinkly Pro app kept working alongside it.
- A Pro controller keeps **one REST login at a time**: when another client logs in, the first client's login stops working. The module logs in again when that happens, so two REST clients on one controller (a second Companion, a script) take turns rather than fail, but a fade may then get a late step. OSC has no login and isn't affected.
- The integer after an OSC `playlist` command is the playlist index, with 0 as the first playlist (verified on PRO).
- "Disable brightness filter" sends only `disabled`, as in Twinkly's guide. The controller keeps the stored level.
- The OSC guide gives the effect handle range as both 0-15 and 0-n. Handles 16 and 17 worked on PRO, so it is 0-n.
- PLUS, Lightwall and MAX models have not been tested.
