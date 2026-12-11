# Spark Buoy

Spark Buoy is a two-player tug duel. Latch the charged buoy, pass it ahead or steal it with a pulse, and slip it into your lit berth. The tide changes both berths every five seconds. The first player to score five times wins. If the 75-second bell rings first, the higher score wins.

![Spark Buoy during a real two-browser match, with tug positions, lit berths and matching rollback checkpoint hashes](docs/screenshots/desktop.png)

[See the 390-pixel local arena and its touch controls](docs/screenshots/narrow.png).

## Play

Use Node.js 24 or newer. The game has no runtime npm dependencies.

```sh
git clone https://github.com/orivstelq/spark-buoy.git
cd spark-buoy
npm start
```

Open [the arena](http://127.0.0.1:8080). Set `SPARK_BUOY_PORT` to choose another loopback port.

| Controls | Direction | Pulse |
| --- | --- | --- |
| Amber, local match | W A S D | F |
| Teal, local match | Arrow keys | / |
| Network duel | Either mapping in your window | F or / |

On a narrow screen, use the touch controls below the arena. **Local match** puts both players on one board. **Network duel** creates a room for two independently simulated browser peers on the same machine. Open the invite in a second window and join with the displayed code. Keep both windows visible so the browser can run both match loops.

A lit berth accepts the buoy when you tow it in or propel it across the line with your pulse. The tow ring counts down while carrying. A pulse also knocks the buoy loose if your rival is ahead and in range. Re-aim as you move, and time your pass before the next tide shift.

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

The relay binds to loopback and is intended for local experimentation. It holds match records in memory, with at most eight rooms. The impaired profiles simulate delivery faults over HTTP. They do not measure OS packet loss or latency between separate machines.

[MIT license](LICENSE) · [Security boundaries](SECURITY.md)
