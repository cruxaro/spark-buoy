# Architecture

Spark Buoy separates the 60 Hz match from rendering, controller sampling, and network I/O. Its state consists of integers and includes the positions, velocity, tow charge, tide frame, scoring, input edges, and cooldowns. Each call to `step` returns a new state based on the two input masks. There is no simulation clock lookup or random generator. Presentation animation reads snapshots without changing them.

The browser treats the latest remote input at or before a frame as its prediction for a missing input. Each local frame records the remote value it used and the snapshot before the next tick. It validates each arrival batch before recording any frames. On an input that differs from its prediction, it restores the earliest affected snapshot, discards provisional results, and resimulates. A strict prediction limit stops an unresponsive peer from aging out a needed snapshot. Confirmed checkpoints cover only contiguous remote and local input.

The relay forwards two seats' input batches and checkpoints. Each simulated path independently schedules controlled delay, jitter and drops. Missing deliveries are retried, while delivered frames may repeat until the receiver acknowledges a contiguous prefix. Profiles are deterministic when driven by the same exchange sequence. The default listener is loopback, and an explicit private IPv4 bind allows independent devices on a trusted LAN. Faults are injected into HTTP application delivery independently of operating-system packet delivery.

Network diagnostics compare two snapshots at the same confirmed frame. The hash covers the complete integer game state. On a difference the inspector identifies the first differing field and shows both reported values. The simulator does not use the peer's state or hash to correct its own game.

## Sources

- [GGPO developer guide](https://github.com/pond3r/ggpo/blob/master/doc/DeveloperGuide.md) on saving game state, replay, and prediction limits.
- [Fix Your Timestep](https://gafferongames.com/post/fix_your_timestep/) on independent fixed-step simulation.
- [Deterministic Lockstep](https://gafferongames.com/post/deterministic_lockstep/) on exchanging inputs under a deterministic state transition and contending with delayed delivery.
