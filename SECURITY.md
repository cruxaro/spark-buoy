# Security boundaries

Spark Buoy binds to 127.0.0.1 by default. An explicit LAN override binds one assigned literal RFC 1918 IPv4 address. Public addresses, wildcard binds, hostnames and IPv6 are rejected. The server checks the exact configured Host, exact Origin and a required application header before handling room actions. It serves a fixed set of application paths and accepts bounded JSON bodies. It does not persist accounts, players' room credentials, or game data.

Room invitation codes fill the second seat. Longer bearer credentials authorize exchanges and leaving, stay in browser memory, and are never put in invite URLs. The server limits rooms, connections, update frequency, input history, message size, lead, and room lifetime. Input records and confirmed checkpoints are immutable within the retained protocol state. A client that cannot advance safely waits rather than dropping a needed rollback state.

State hashes compare deterministic evidence between cooperating clients. They do not enforce competitive fairness or protect against a client falsifying its own state. The relay uses HTTP, so room credentials and inputs on a LAN are visible to parties that can observe that traffic. Use loopback or a trusted private LAN. Keep the game behind that boundary without public port forwarding.

Report vulnerabilities privately through GitHub's private vulnerability reporting when available. Include only synthetic room data.
