# Verification

The game test plays a complete match through the production step function and checks the latch, pulse, score, changing berth, timeout and frozen result transitions.

The rollback test drives two clients with the same recorded player input streams as an independent fresh simulation. Neither client's rewind, checkpoints, nor relay output are used as the reference. Each experiment resolves 750 input frames, compares both complete states to the on-time oracle, and compares same-frame confirmed state checksums.

The three delivery profiles are run against three fixed seeds. In Chop and Squall, the test requires observed delays, reordered delivery, and rewinds on both peers. In Squall, it also requires actual simulated drops and retries along both paths. Another test drives the same room implementation used by the HTTP service and checks immutable inputs and checkpoints, seat authorization, and expiration.

A stall test advances exactly to the bounded prediction window, then supplies out-of-order remote input. The replay equals a fresh simulation tick for tick at the corrected frame. The desync test checks that a changed Teal Y coordinate is identified, even though the actual game never mutates a peer's reported state.

Chrome verifies a local match and its 390 px controls, then opens two separate browser contexts, joins a Squall room, sends real keyboard inputs, and checks replays and confirmed checkpoint agreement. Workflows upload representative screenshots captured from the running game.

The Linux CI job also creates an isolated network namespace with a private IPv4 address on its loopback interface. Two independent TCP clients concurrently submit their own controls to the explicitly configured listener and converge with an on-time oracle under Squall. This test checks that the private bind does not also listen at 127.0.0.1 and rejects a different Host or Origin. No physical network interface is needed.
