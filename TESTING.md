# Hardware test plan

Step-by-step checks to run against a real Twinkly Pro controller. Run them in order; later tests assume the earlier ones passed. Each test lists what you should see and what to write down.

## Test 0: Preparation

1. **Get the module into Companion.** In the repo, run:

   ```bash
   yarn install
   yarn build
   ```

   The project needs Yarn 4 (`packageManager` in package.json). If `yarn` reports a version mismatch, your global Yarn is v1 or your Corepack is too old. Run `npx -y corepack@latest yarn install` and `npx -y corepack@latest yarn build` instead, or update Corepack (`npm install -g corepack@latest && corepack enable`).

   Then, in the Companion launcher's advanced settings, point the developer-modules path at the folder _containing_ the repo folder and **enable developer modules**. Setting the path alone isn't enough. Or run `yarn package` and import the `twinkly-pro-0.1.0.tgz` it creates. Restart Companion if the module doesn't appear. If both an imported copy and the dev copy are installed, check that the connection uses the "(Dev)" version.

2. **Enable OSC on the controller.** In the Twinkly Pro app go to **Devices > your Object > Object Information > Device Information > Advanced Configuration**, scroll to **OTHER**, enable **OSC**, then save and confirm.
3. **Write down these values from the app:** the controller's **IP address**, **MAC address** and **model** (PRO, MAX, PLUS or Lightwall). Note the IDs of two or three installed effects: on the device's **Controls** tab, press and hold an effect. The popup shows `ID:[#] [Name]` (the ID is the handle) and the effect's UUID.
4. **Add the module in Companion.** Create a connection of type "Twinkly Pro" and set:
   - Controller IP: the controller's IP
   - Port: `9000`
   - Default target: `All Twinkly controllers (*)`
   - Tick **Log every OSC message sent**
5. **Check the status.** It should show OK (green). That only means the UDP socket opened. It doesn't prove the controller is reachable.
6. **Optional but useful: send a message without Companion,** to check the controller itself. On a Mac or Linux machine on the same network, install `oscsend` (the `liblo-utils` package) and run:
   ```bash
   oscsend CONTROLLER_IP 9000 "/v1/*/application/mode" s off
   ```
   If the lights go off, the controller and network are fine. If not, fix that before testing the module.

## Test 1: Basic commands with the wildcard target

1. Make a button and add the **Lights off** action. Press it.
2. Make a second button with **Play effect (movie mode)**, set to _Handle_ and your first effect's handle number. Press it.

Expected: the lights turn off, then the effect plays. The Companion log shows a line like `OSC -> 192.168.x.x:9000 /v1/*/application/mode ...`.

Write down: whether each worked, and how long the lights took to respond.

## Test 2: Specific controller ID

1. In the module config, set **Default target** to _Specific controller_. Choose the product type that matches your model (PRO/MAX or PLUS/Lightwall) and enter the MAC address. Any separator style works.
2. Press **Lights off**, then **Play effect** again.
3. Check the Companion log. The address should look like `/v1/TwPRO304950a030ec/application/mode`, with your own MAC.

If the lights respond, the ID format works. If they don't, switch the product type to the other option and retry, then write down which prefix your model needs.

## Test 3: Broadcast

1. Set the controller IP in the config to `255.255.255.255` and the target back to `All Twinkly controllers (*)`. Press **Lights off**, then **Play effect**.
2. Change the IP to your subnet's broadcast address. For example, if the controller is `192.168.0.104` on a standard `/24` network, use `192.168.0.255`. Repeat the two presses.

Write down: which of the two broadcast addresses worked. Some routers and switches block one of them, and that's useful to know.

When you finish, set the config back to the controller's IP.

## Test 4: Brightness

Make buttons for each of these and press them in order, watching the lights:

1. **Set brightness** to `50`, then `100`, then `10`.
2. **Adjust brightness (relative)** with `+20`, then `-20`.
3. **Brightness filter on/off** with _Enabled_ off, then on.

Write down:

- whether absolute and relative changes both work, and whether relative changes are visibly the size you expect
- what the lights do when the filter is switched off (the module sends only `disabled`, as in Twinkly's guide)
- whether the filter switching back on restores the previous level

## Test 5: Effect handles and UUIDs

1. **Play effect** by _Handle_, for each of the 2-3 handles you noted. Confirm each plays the effect the app lists under that handle.
2. If you have more than 16 effects, try handle `16` and above.
3. **Play effect** by _UUID_, pasting one of the UUIDs from the app.

Write down: whether handles above 15 work, and whether UUIDs behave the same as handles.

## Test 6: Playlist

1. Press **Start playlist** with index `0`.
2. Press it again with index `1`, then `2`, if you have more than one playlist.

Write down: whether the playlist starts, and whether the index value changes which playlist plays. The OSC guide never explains that number, so this is the main open question.

## Test 7: Scan

Verified on PRO hardware; repeat on any other model (PLUS, Lightwall, MAX) to see how it replies.

1. In Companion, press a button with **Rescan network for controllers**. Wait about 5 seconds.
2. Read the module log. Each reply shows the IP, the type (Twinkly Pro, Twinkly, or unrecognised), the name and the raw hex. Pro controllers also get a suggested device ID.
3. Compare each suggested ID with the MAC shown in the Twinkly Pro app. The name suffix should equal the last 3 bytes of the MAC and the ID should be `TwPRO` followed by the full MAC.

Write down: any controller listed as unrecognised, any Pro controller without a suggested ID (for example PLUS or Lightwall models), and any suggested ID that doesn't match the app's MAC.

If nothing replies, capture the probe to see whether it leaves the machine:

```bash
sudo tcpdump -i any -n -X udp port 5555
```

On Windows, use Wireshark with the capture filter `udp port 5555`.

## Test 8: Check the state tracking

1. Press **Play effect** from Companion, then change the effect from the Twinkly Pro app.
2. Check the button's feedback and the `mode` and `effect` variables in Companion.

Expected: Companion still shows the effect it last sent, not the one you chose in the app. That's expected, because the controller sends no replies.

Write down: if it changes by itself, since that would mean the controller does report state.

## What to report

Trimmed to the relevant lines:

- your model, and which of Tests 1-6 passed or failed
- the Companion log lines from Test 7, including any unrecognised replies and their hex
- the answers to the open questions: the handle range, the playlist index, and which broadcast address worked (the `disabled` brightness value is settled: send only `disabled`)
- the tcpdump output from Test 7 if the scan found nothing

## Results

### 2026-11-23: PRO (TWPRO1500ETHP), firmware 4.1.0

Setup: three PRO controllers on one `/22` subnet. Two of them form a group with a master. Commands went to the master (`192.168.7.187`) unless noted. They were sent from a script using the module's own OSC encoder, and the brightness example was also sent with `oscsend`.

| Test           | Result                                                                                                                                                                                                                                                                                                         |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1: `*` target  | Pass. `off` and `movie <handle>` work.                                                                                                                                                                                                                                                                         |
| 2: specific ID | Pass. `TwPRO` + lowercase MAC works. The group master passes commands on to the other group member, with both `*` and its own ID.                                                                                                                                                                              |
| 3: broadcast   | Pass. `255.255.255.255` and the subnet broadcast both work. With `*`, broadcast reaches every Pro controller on the subnet, including ones outside the group.                                                                                                                                                  |
| 4: brightness  | **Fail.** No visible change and no change in the app, in any form: `enabled A 50`/`A 5`, `R -50`, float values, lowercase `a`, bare int/float, filter `disabled` then `enabled`, `*` and specific ID, master and non-master. Twinkly's own example sent with `oscsend` also failed. Open question for Twinkly. |
| 5: handles     | Pass. Handles start at 0 in the app's list order. 16 and 17 work, so the guide's "0-15" limit doesn't apply. Handles that don't exist (18, 40) are ignored and the current effect keeps playing.                                                                                                               |
| 5: UUID        | Pass. Upper and lower case both work.                                                                                                                                                                                                                                                                          |
| 6: playlist    | Pass. The index selects the playlist (0 = first, 1 = second). An index that doesn't exist (5) is ignored.                                                                                                                                                                                                      |
| 7: scan        | Pass. All 3 PRO controllers and 2 Twinkly lights replied. All suggested IDs matched the MACs in the app (`304950` prefix confirmed on 3 units).                                                                                                                                                                |
| 8: state       | No replies were received within 3 s of a command. As expected, the module only knows what it last sent.                                                                                                                                                                                                        |

Notes:

- On a Mac with a VPN, sending to `255.255.255.255` sometimes failed with `EHOSTUNREACH`, which used to abort the whole scan. The scan now logs the failure for that address and carries on with the others.
- Not tested: PLUS, Lightwall and MAX models.

#### Module buttons via Companion's HTTP API (same day)

Buttons were pressed with `POST /api/location/1/<row>/<col>/press`, and the sent OSC was read from the connection log. The connection host was `255.255.255.255`.

- Lights off (Tree Back's ID), Play effect 0 (`*`), Start playlist 0 (`*`) and Scan all worked as expected.
- **A specific ID filters even over broadcast.** Lights off addressed to `TwPRO304950a00f6c` turned off that controller's group, and Deck (a different ID) ignored it. With `*`, Deck switched effect too.
- Deck has no playlists and ignored `playlist 0`.
- All six brightness buttons sent the expected messages and the variables tracked them (50, +25, -25, filter off/on restoring 50, then 10), but the lights stayed at full brightness.

#### Local REST API (same day)

The controllers serve the Twinkly REST API on HTTP port 80 under `/xled/v2/`. Twinkly's own API reference covers its cloud form, and the local endpoints follow the community xled-docs. It is the Twinkly API (see [xled-docs](https://xled-docs.readthedocs.io), which describes `/xled/v1/`) with a new version prefix. `/xled/v1/...` returns 404 on PRO.

- **No login needed:** `GET gestalt` (name, model, group role and uid, `osc_en`, `artnet_en`, `max_movies` 32, `max_playlists` 4, network). `GET status`.
- **Login:** `POST login {"challenge": <base64 of 32 random bytes>}` returns `authentication_token`, `challenge-response` and `expires_in` 14400. Then `POST verify {"challenge-response": ...}` with header `X-Auth-Token`. The Twinkly Pro app kept working alongside it.
- **Read:** `application/mode` (mode, and for a playlist its name and current step), `summary`, `movies` (handle, name, UUID), `playlists`, `led/out/brightness`, `led/color`, `led/out/hue`, `osc`.
- **Write `application/mode`:** `{"mode":"off"}`, `{"mode":"movie","unique_id":...}` and `{"mode":"playlist","unique_id":...}` all work. Content can only be chosen by UUID: `id`, `movie_id`, `index` and `handle` were all ignored.
- **Write `led/out/brightness`:** `{"mode":"enabled","type":"A"|"R","value":n}` **works**. Values of 1, 10, 30 and 50 were visible on both trees, and the master passes the setting to the group (the slave reads back the same value). Relative changes stop at 0. `disabled` keeps the stored value. The Twinkly Pro app reflects changes sent over REST, brightness included. In the first test it still showed 100%, probably until its screen was refreshed.
- A group slave's `application/mode` doesn't show the group's playlist, so state has to be read from the master.

Module in REST mode (host `192.168.7.187`, state read every 2 s), pressed through the HTTP API:

| Button                                    | Result                                                                                                         |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Lights off                                | Pass. The controller then reported `mode = off`.                                                               |
| Play effect 0 (by handle)                 | Pass. The handle was converted to its UUID, and the controller reported "Twist Vertigo".                       |
| Set brightness 10                         | Pass. The trees dimmed, and the controller reported 10.                                                        |
| Start playlist 0                          | Pass. Playlist "Xmas 1" started, and its current step "Candy Cane Strip" was shown.                            |
| Change made in the app (50 %, Xmas Rotor) | Pass. Companion showed `effect = 3`, "Xmas Rotor", brightness 50 within one poll. **Test 8 passes with REST.** |
| OSC mode after the refactor               | Pass. `movie 0` to broadcast, `state_source = assumed`.                                                        |

### 2026-11-23: Twinkly lights, firmware 2.11.0

Devices: Squares (TWQ064STW, firmware family T) and Line (TWL100STW, family S). Both serve only `/xled/v1/`, and `/xled/v2/gestalt` returns 404, which is how the module tells them apart from Pro. They use the same login as Pro. The status code is a top-level `code` rather than `result.code`.

| Command         | Request                                                                                      | Result                                                                                                       |
| --------------- | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Read mode       | `GET led/mode`                                                                               | Pass. Same fields as Pro's `application/mode`. Extra modes are `effect` (built-in) and `color`.              |
| Off             | `POST led/mode {"mode":"off"}`                                                               | Pass. Squares went dark.                                                                                     |
| Play effect     | `POST movies/current {"id": n}` or `{"unique_id": …}`, then `POST led/mode {"mode":"movie"}` | Pass. `movies/current` alone doesn't leave playlist mode. `led/mode {"mode":"movie","id":n}` ignores the id. |
| Playlist        | `POST led/mode {"mode":"playlist"}`                                                          | Pass. There is a single playlist (`GET playlist`).                                                           |
| Built-in effect | `POST led/effects/current {"effect_id": n}`, then `led/mode {"mode":"effect"}`               | Pass. Line has 5 built-in effects and Squares has 1.                                                         |
| Brightness      | `POST led/out/brightness`                                                                    | Pass. Line dimmed to 10%.                                                                                    |
| Module client   | `detectFamily` and every command above                                                       | Pass on Squares and Line, and on Tree Back for Pro.                                                          |

### 2026-11-23: Art-Net, PRO (TWPRO1500ETHP), firmware 4.1.0

Tried because another user reported Art-Net problems from an MA Lighting grandMA2 console after 4.1.0, and to judge whether Art-Net is worth adding to the module. Twinkly's [DMX / Art-Net guide](https://help.twinklypro.com/guides/dmx-artnet/) describes ten channels per fixture (brightness, mode, R, G, B, W, effect, playlist, reserved, control).

Setup: Art-Net was enabled in the Twinkly Pro app on the group master (`192.168.7.187`) only, with Net 0, Sub-Net 0, Universe 0, DMX address 1. The model is fixed to Basic 8-bit on PRO. DHCP stayed on. The slave did not have Art-Net enabled. Frames were hand-built `ArtDmx` packets (about 40 per second for 3 seconds) sent by unicast to the master.

| Check                            | Result                                                                                                                                                                                                                                                                                                                                                                                                   |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Enabling Art-Net                 | Pass. `GET gestalt` then reports `artnet_en: true`. The setting can only be changed in the app.                                                                                                                                                                                                                                                                                                          |
| Color mode (ch1-5)               | Pass. `255,0,255,0,0,0,0,0,0,0` turned both trees red, and they stayed red after the frames stopped.                                                                                                                                                                                                                                                                                                     |
| Group relay                      | Pass. The slave followed the master with Art-Net disabled on the slave.                                                                                                                                                                                                                                                                                                                                  |
| Brightness (ch1)                 | Pass. `64` dimmed to about 25%.                                                                                                                                                                                                                                                                                                                                                                          |
| Effect select (ch2 = 64, ch7)    | Pass. `ch7 = 0` played the first effect and `ch7 = 16` the third.                                                                                                                                                                                                                                                                                                                                        |
| Playlist select (ch2 = 128, ch8) | Pass. `ch8 = 0` and `ch8 = 32` selected the first and second playlists.                                                                                                                                                                                                                                                                                                                                  |
| Off / on (ch10)                  | Pass. `255` turned the lights off and `0` brought them back.                                                                                                                                                                                                                                                                                                                                             |
| REST state after Art-Net         | Pass. `application/mode` followed every change (movie, playlist name, off). `led/out/brightness` followed too: `enabled` with a value near the percentage below full, and `disabled` at full, keeping the stored value.                                                                                                                                                                                  |
| **REST session after Art-Net**   | **Inconclusive (corrected 2026-11-26).** Existing REST tokens were rejected (`401`, `result.code` 2401) after each Art-Net burst. But the controller keeps one REST session at a time (a second login invalidates the first), and tokens also died with no Art-Net traffic while another client, probably Companion's own poller, was logging in. Whether Art-Net itself ends REST sessions is untested. |

**Broadcast:** Pass. `ArtDmx` color frames sent to the subnet broadcast (`192.168.7.255`) and to `255.255.255.255` both reached the master and the slave (blue, then green). The Deck, which has Art-Net off, did not react to either.

**ArtPoll:** No reply. With Art-Net enabled, `ArtPoll` packets sent by unicast, to the subnet broadcast (`192.168.7.255`) and to `255.255.255.255` got no `ArtPollReply` from the master or from anything else, seen in a `tcpdump -i any udp port 6454` capture on the sending Mac. A console or tool that finds Art-Net nodes by polling will not list the controller. Consoles that send `ArtDmx` to a configured IP or by broadcast don't need a reply.

Conclusion: Art-Net is not broken by 4.1.0 for direct, unicast, Net 0 / Sub-Net 0 / Universe 0 control, which leaves the console configuration as the likely cause of the grandMA2 report.

### 2026-11-25: OSC brightness works with `led/out/brightness` (supersedes the Test 4 failure above)

Twinkly support (Gianmarco) suggested `/v1/TwPRO*/led/out/brightness "enabled" "A" 50` and sent the "Twinkly Pro Third-party Controls 2026" PDF. The module and the earlier tests used `led/brightness`; the PDF's brightness slide gives `/v1/<device_id>/led/out/brightness`, the same path REST uses. Tested on the Tree Back master (`192.168.7.187`) with its own ID `TwPRO304950a00f6c`, by unicast, with the result read back over REST:

| Sent (after the address `/v1/TwPRO304950a00f6c/led/out/brightness`) | REST `led/out/brightness` afterwards              |
| ------------------------------------------------------------------- | ------------------------------------------------- |
| `enabled A 50` (from 100)                                           | `enabled`, 50. Both trees visibly dimmed.         |
| `enabled R -20`                                                     | `enabled`, 30                                     |
| `enabled R 20`                                                      | `enabled`, 50                                     |
| `disabled` (mode only, as in the PDF)                               | `disabled`, 50 (stored value kept)                |
| `enabled A 30`, then `disabled A 100`                               | `disabled`, 30 (the extra arguments are harmless) |
| `enabled A 100`                                                     | `enabled`, 100                                    |

The module now sends `led/out/brightness`, and only `disabled` when switching the filter off. This answers the last open question from "What to report": the `disabled` value isn't needed.

Other points from the PDF:

- OSC needs firmware v3.5.0 or later on TWPRO1500ETHP, TWPROCTRLPLC21 and TWPROCTRLSPI21. 4.1.0 is fine.
- It documents the effect handle as `[0..15]`. Handles 16 and 17 worked on PRO, as recorded above.
- `application/mode` lists a `color` mode next to `off`, `movie` and `playlist`. The module doesn't send it and it hasn't been tested.
- Commands to a group go to the master only, as already seen.

### 2026-11-26: Color mode and REST sessions (PRO firmware 4.1.0)

The Third-party Controls PDF lists `color` as an application mode but gives no arguments for it. Probed on the Tree Back master with its own ID, reading the mode back over REST each time:

| Method | Sent                                                                           | Result                                                                                             |
| ------ | ------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------- |
| OSC    | `application/mode color` (no arguments)                                        | Ignored.                                                                                           |
| OSC    | `application/mode color 255 0 0`, `color 0 0 255`                              | Works. Ints 0-255 in R, G, B order. REST then reads `mode: color` with the same `color_config`.    |
| OSC    | `application/mode color 10 20 30 200`                                          | Works. A fourth (white) value is accepted, but `color_config` shows only R, G, B.                  |
| OSC    | `led/color 255 255 0` (and `led/out/color`, `application/color`)               | No effect. Not commands.                                                                           |
| REST   | `POST application/mode {"mode":"color","color_config":{"red","green","blue"}}` | Works. Also accepts `hue`, `saturation`, `value` in `color_config`.                                |
| REST   | `POST application/mode {"mode":"color","red":..,"green":..,"blue":..}`         | 200 but ignored: the color must be inside `color_config`.                                          |
| REST   | `POST led/color {"red",...}` while the mode is `off`                           | 403 (code 2403). With the mode already `color`, `led/color` with hue, saturation and value worked. |

`GET led/color` reports the last color (red, green, blue, hue, saturation, value), including one set over Art-Net.

**REST sessions:** a second login invalidates the first token (A valid, then B logs in, then A gets 401). In a loop reading `application/mode` every 500 ms with nothing else running from the test Mac, the token was rejected after about 1.6 s, because another client logged in. Any other REST client on the same controller (a second Companion, a script, possibly the app) will therefore knock the module out until it logs in again. The module re-logs in after a 401, so two clients fight each other rather than fail permanently.

#### 2026-11-26: Color and fades through the module's own classes

Driven from a script that used the module's compiled `OscController`, `RestController` and fade helpers against the Tree Back master (a group of two trees), watching both trees.

| Check                                                    | Result                                                                                                                                                                                              |
| -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| OSC color red (instant)                                  | Pass. The module's packet is byte-for-byte what the hand-built sender sent.                                                                                                                         |
| OSC color fade red to blue, 4 s                          | At 100 ms steps: fairly smooth, with a couple of stutter steps. At **50 ms**: smooth. The controller renders about 12 frames a second (`frame_rate` 12, about 83 ms), so OSC now steps every 50 ms. |
| OSC brightness fade 100% to 20% (4 s), 20% to 100% (3 s) | Pass. Smooth; a slight stutter on the way up. The controller reported the target level after each.                                                                                                  |
| REST color (instant)                                     | Pass. `application/mode` with `color_config`.                                                                                                                                                       |
| REST brightness fade, 8 s, 250 ms steps                  | Reached the target in 8.1 s. Noticeable small steps.                                                                                                                                                |
| REST brightness fade, 8 s, **125 ms** steps              | Reached the target in 8.0 s. Much smoother. REST now steps every 125 ms.                                                                                                                            |

Found along the way:

- A REST color fade (green to magenta, 4 s) took 4.4 s and looked steppier than the REST brightness fades, even at 125 ms steps. Timing each call explains it: `POST application/mode` with a color takes about **180 ms**, against about 28 ms for a brightness POST and about 35 ms for a GET. While the lights already show a solid color, `POST led/color {"red","green","blue"}` works too, reads back correctly and takes about **28 ms**. A color fade therefore sets the color mode with its first step and uses `led/color` for the rest. Steps also run on a fixed schedule now, instead of sleeping a full step after each send, and a fade never sleeps for a negative time when a slow send overruns the end. All three have unit tests.
- Re-run after those changes, a REST color fade from magenta to green over 4 s took 4.0 s and looked noticeably smoother, with two stutters.
- The REST read-back often returned `401` while a fade was running: another REST client was logging in and ending the module's login (see Known limitations).
- A first attempt to drive the module sent nothing, because the test script closed its UDP socket before the datagram left. The packet itself was correct.

#### 2026-11-26: Solid color on Twinkly Squares (TWQ064STW, firmware 2.11.0)

Probed with the module's REST client (consumer family), watching the Squares, which were off to start with:

| Request                                                                                | Result                                                                                                                        |
| -------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `POST led/color {"red":255,"green":0,"blue":0}`, then `POST led/mode {"mode":"color"}` | Pass. Solid red. `led/mode` then reads `mode: color` with a `color_config` (red 255, green 1, blue 1, hue 0, saturation 254). |
| `POST led/color {"red":0,"green":0,"blue":255}` alone, while in color mode             | Pass. Changed to solid blue.                                                                                                  |
| Timing                                                                                 | `POST led/color` median about 88 ms (max 226 ms) and `GET led/mode` about 100 ms, slower than on Pro.                         |

The controller rounds colors a little (saturation 254, and a stored 0, 17, 200 read back as 0, 21, 200). One restore failed with `verify: controller returned code 1102`, probably another client logging in at the same moment, and a retry worked.

Color fade through the module's own `RestController` and fade helpers (red to blue, 4 s, 125 ms steps): it took 4.1 s but looked **steppy**. A single `led/color` jump snaps to the new color, so the Squares don't smooth between updates. Logging the sends showed why: 23 updates in 4 s instead of 32, with a median gap of 126 ms but a worst gap of 500 ms. The Squares usually answer a color update in about 90 ms but sometimes stall for 250-500 ms, which skips several steps at once. A second run looked a little better. Fades on Twinkly lights over REST are limited by the light's response time, so they look coarser than on Pro (about 28 ms per color update).

### 2026-11-28: Wildcard reach, AWW strings and wildcard fades (PRO firmware 4.1.0)

Raw OSC color to one controller at a time (Tree Front is a group slave, Tree Back its master, Deck stands alone), read back over REST:

| Command                               | Tree Front | Tree Back | Deck      |
| ------------------------------------- | ---------- | --------- | --------- |
| red to the slave by its own ID        | unchanged  | unchanged | unchanged |
| blue to the master by its own ID      | blue       | blue      | unchanged |
| green, `TwPRO*` sent to the master IP | green      | green     | unchanged |
| green, `TwPRO*` sent to the Deck IP   | unchanged  | unchanged | green     |
| white, `*` sent to the master IP      | white      | white     | unchanged |

A slave ignores OSC color sent to it directly, so commands go to the group master. A wildcard reaches only the controller whose IP it was sent to, plus the group that controller leads. `*` and `TwPRO*` behaved the same. That is why a wildcard can fade from the connection controller's state (below).

**AWW strings (the Deck).** `gestalt` reports `device_config.led_profile` ("AWW" on the Deck, "RGB" on the trees; `led_id` 9 and 8) without a login. `led/color` takes RGB only; a `white` field is accepted but reads back black. By eye on the Deck: (255, 0, 0) is amber, (0, 255, 0) warm white, (0, 0, 255) cool white, (0, 255, 255) a cool-leaning white and (0, 255, 110) a neutral white. So AWW takes the RGB channels as amber, warm white and cool white. RGBW strings haven't been tried (not at hand).

**Retail lights report the LED type too (2026-12-20).** The Line (TWL100STW) and the Squares (TWQ064STW) put `led_profile` at the top level of `/xled/v1/gestalt`, not in `device_config`, and both say "RGB". The module reads either place.

**Fade out on retail lights (2026-12-20).** On a Line and Squares over REST, the "Fade out 5 s" preset jittered, snapped back to full at the end, then faded out again by itself. A single `led/out/brightness` of 0 explains it: about 60 ms later the light reads mode `off` with brightness reset to 100. The light's own off command works and keeps the stored brightness, but setting a brightness while it is off switches it back on (mode back to what it was, here `movie`, at that brightness). So a change to 0 on these lights stops at 1%, sends off, and leaves the stored brightness at 1%; a fade in from there starts with a brightness step, which switches the light on at 1% and carries on up. Pro stays on at 0, so it is unchanged. Checked with the module's real `setBrightness`, `RestController` and `LiveConnection`, 5 s fades, polling off and on (2 s):

| Light   | Fade out                         | Fade in                                    | Result                                           |
| ------- | -------------------------------- | ------------------------------------------ | ------------------------------------------------ |
| Line    | 32-35 steps, then off, stays off | 26-34 steps, back on in "Zmas snake" at 99 | smooth, no snap back, polling made no difference |
| Squares | 19 steps, then off, stays off    | 19-22 steps, back on in its previous mode  | smooth but each step visible, same with polling  |

The Squares answer slowly, so a 5 s fade is only about 19 steps; there is no way around that. A light that was in colour mode before the off came back in colour mode, and one on a playlist came back on the playlist. The module records the mode as unknown after a fade in from off until the next poll reads it.

**Wildcard fades** (the module's real `setColor`, `setBrightness` and `OscController`, default target `TwPRO*`, sent to the master IP, state marked as read back):

| Fade                         | Took    | Commands | Result                                                 |
| ---------------------------- | ------- | -------- | ------------------------------------------------------ |
| color, blue to red, 6 s      | 6002 ms | 120      | both trees together, no jump on the first step, smooth |
| brightness, 100% to 20%, 4 s | 4002 ms | 80       | both trees together, smooth                            |
| brightness, 20% to 100%, 4 s | 4002 ms | 80       | both trees together, smooth                            |

**Color presets** were tuned by eye on the trees. These pixels show green strongly, so the warm colors need far less green than textbook RGB (for example Orange is 255, 25, 0 and Yellow 255, 130, 0).

## Open items

As of 2026-11-28, after the hardware tests above.

### Waiting on Twinkly

- **Twinkly's online OSC guide.** Its brightness example, sent with `oscsend` on 4.1.0, did nothing (2026-11-23). Twinkly's "Third-party Controls" PDF and their support reply use `led/out/brightness`, which works. Check that the online guide has the same address.
- **Art-Net ArtPoll.** The controller doesn't reply to `ArtPoll`, so consoles that discover nodes by polling won't list it. Worth telling Twinkly.
- **Re-run Tests 4 and the Art-Net checks after any firmware update.**

### Not yet tested on hardware

- **Solid color on other Twinkly lights.** Verified on the Squares only, including a color fade (steppy, see above). The Line (TWL100STW, family S) hasn't been tried.
- **A color fade over a broadcast address with assumed state.** The fades above were run with a controller IP.
- **PLUS, Lightwall and MAX models** (any method). To check on each:
  - the OSC device ID prefix (`TwPLUS` for PLUS and Lightwall is assumed from the guide)
  - whether the MAC starts with `304950` (only confirmed on PRO)
  - the name in the discovery reply, and whether a suggested ID can be built from it
  - whether `/xled/v2/` REST works, and what gestalt reports
- **Other Twinkly (non-Pro) models and firmware.** Only firmware 2.11.0 (families T and S) has been tested. Older lights may differ.
- **Pro firmware other than 4.1.0.** Nothing in Twinkly's OSC guide covers the `/xled/v2/` REST API, so check REST after any firmware update.
- **Token expiry.** A REST login lasts 4 hours. Logging in again after a 401 is covered by unit tests but hasn't been seen on a device. A connection left running for more than 4 hours would show it.
- **A group whose master is offline.** Discovery should list the slave with a warning. Covered by unit tests only.
- **Following a device after DHCP gives it a new IP.** Covered by unit tests only.
- **Discovery across subnets or VLANs.** Only one /22 network has been tested. The scan only reaches networks this computer is on.

### Known limitations

- **One REST login per controller.** A second login (another Companion, a script, possibly the app) ends the first client's login. The module logs in again after a `401`, so two REST clients take turns, but a fade may get a late step. OSC isn't affected.
- **Fades are made by Companion.** The controller has no fade command, so a fade is a series of steps and needs a known starting level or color.
- **No state from slaves.** A group slave doesn't report the group's playlist, so state must be read from the master.
- **Built-in effects aren't read back.** When a Twinkly light is in `effect` mode, the module doesn't read which built-in effect is playing (`led/effects/current` isn't polled).
- **The Effect matches feedback accepts a handle, UUID or name.** An effect named like a number (e.g. "3") can collide with handle 3.
- **Art-Net isn't implemented.** The controllers report `artnet_en`, and Art-Net channel 1 is brightness. It could be a third control method, but needs a fixed controller IP and Art-Net enabled in the app.

### Retail RGBW white-channel patch (pending hardware verification)

A [published retail RGBW Icicle test](https://github.com/home-assistant/core/issues/83570)
on firmware 2.8.15 confirmed a POST to `/xled/v1/led/color` with
`{"red":128,"green":64,"blue":32,"white":16}` and matching readback. The
patch uses that fourth channel only when a consumer REST connection reports
`RGBW` in gestalt. Pro, OSC, RGB, AWW and unknown profiles still send three
channels. A missing or invalid four-channel readback means the color is
unknown; a fade then falls back to an instant change rather than guessing W.

Still to verify on an actual retail RGBW light:

- Record model, firmware and prior mode/color/brightness. In Companion select
  REST, confirm the profile is RGBW, and use a low comfortable brightness.
- Set RGB to black and vary White LED (0, 64, 128, 255); verify the independent
  white emitter, matching readback (allow for rounding), and the white variable.
- Set a saturated RGB color with white at zero; verify no residual white.
  Confirm that an existing RGB preset clears a previously nonzero W.
- Fade between mixed colors, including a white-only fade, with state reading
  off and on. Verify the last step and feedback, and interrupt one fade with
  another to check that it carries on from the last step.
- Try Kelvin at 2000, 2700, 4000 and 6500 K with Use dedicated white LED
  enabled and disabled. Compare by eye; the optional shared-RGB-to-W split is
  only an approximation, not a calibrated CCT or brightness mapping.
- Restore the original settings; leave issue #6 open until verified.
