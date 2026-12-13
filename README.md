# Spark Buoy

Spark Buoy is a two-player tug duel. Latch the charged buoy, pass it ahead or steal it with a pulse, and slip it into your lit berth. The tide changes both berths every five seconds. The first player to score five times wins. If the 75-second bell rings first, the higher score wins.

![Spark Buoy during a real two-browser match, with tug positions, lit berths and matching rollback checkpoint hashes](docs/screenshots/desktop.png)

[See the 390-pixel local arena and its touch controls](docs/screenshots/narrow.png).

## Play

Use Node.js 24 or newer. The game has no runtime npm dependencies.

Sign in to GitHub CLI with an account that has access to the private repository.

```sh
gh repo clone cruxaro/spark-buoy
cd spark-buoy
npm start
```

Open [the arena](http://127.0.0.1:8080). Set `SPARK_BUOY_PORT` to choose another loopback port.

| Controls | Direction | Pulse |
| --- | --- | --- |
| Amber, local match | W A S D | F |
| Teal, local match | Arrow keys | / |
| Network duel | Either mapping in your window | F or / |

On a narrow screen, use the touch controls below the arena. **Local match** puts both keyboard mappings on one board. **Network duel** creates a room for two independently simulated browser peers. On loopback, open the invite in a second visible browser window to inspect both peers. Keyboard input goes to the focused window. Use a trusted private LAN and a second device for two players with independent controls.

A lit berth accepts the buoy when the buoy itself enters the marked area, whether you tow it in or propel it with your pulse. The tow ring counts down while carrying. A pulse also knocks the buoy loose if your rival is ahead and in range. Re-aim as you move, and time your pass before the next tide shift.

### Play on two devices

On a trusted home or lab LAN, find the host device's assigned private IPv4 address and use it explicitly. This example assumes the host has `192.168.1.20`.

```sh
SPARK_BUOY_LAN_ADDRESS=192.168.1.20 npm start
```

The server prints `http://192.168.1.20:8080` for this example. Open that exact URL on both devices. Create a room on the first and enter its code on the second. The address must be an assigned literal in an RFC 1918 network. The server binds only that address, and validates it as the expected Host and browser Origin. Keep the server on loopback or a trusted LAN without public port forwarding. LAN transport is HTTP.

## Inspect rollback

Select a room condition before starting the network duel.

- **Clear water** forwards inputs as soon as the next exchange is available.
- **Chop** adds per-frame delay and deterministic jitter.
- **Squall** adds delay, jitter, and simulated dropped deliveries. Each input is eventually retried.

The optional **Rollback inspector** shows the simulated and confirmed frame counts, rollbacks, replayed frames, simulated losses, and matching confirmed hashes. If peers report different states at the same checkpoint, the inspector shows the first divergent field with both values. The game uses the same deterministic simulation for local and network matches.

## Verify

```sh
npm ci --ignore-scripts
npm test
npm run test:browser
```

The unit suite verifies game mechanics and compares two independently advancing clients against fresh, on-time simulations. It exercises three delivery profiles with three deterministic seeds per profile, and checks direct room relay synchronization. The browser test uses installed Google Chrome and exercises local play, touch controls, and two separate browser contexts exchanging actual game inputs. See the [architecture](docs/architecture.md) and [verification procedure](docs/verification.md).

The relay uses loopback by default and holds at most eight in-memory rooms. The impaired profiles simulate delivery faults over HTTP. They do not measure OS packet loss or a network path's underlying latency.

[MIT license](LICENSE) · [Security boundaries](SECURITY.md)
