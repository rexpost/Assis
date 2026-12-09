# Remote mode — Phase 3 design

Remote mode is not enabled in Phase 1. This document records the intended deployment boundary so early integrations do not accidentally create an unauthenticated remote execution service.

## Intended topology

```text
Android / thin client
       │ WebSocket + paired device token
       ▼
ForgeAI server on user's PC or VPS
       ├── provider adapters (model calls stay here)
       ├── permission engine (authoritative)
       ├── workspace sandbox (authoritative)
       └── task/session event stream
```

The phone is a thin client in remote mode. Model calls, file access, command execution and git operations happen on the server. The server returns plans, streamed text, tool status, diffs and approval requests.

## Pairing and network exposure

- Bind to loopback by default.
- Pair by QR code containing a short-lived high-entropy token and server fingerprint.
- Require explicit confirmation on both devices.
- Allow revocation of a paired client.
- Use TLS for traffic crossing an untrusted network.
- Tailscale is the preferred simple private-network path. Cloudflare Tunnel or ngrok may be documented as optional alternatives, but must be an explicit user choice.
- Never expose the server unauthenticated to the public internet.

## Approval integrity

Every approval request must be bound to the exact session, tool call, command or diff hash, and expiry. The server revalidates the hash and permission policy when an approval arrives. The client cannot grant itself access by sending an arbitrary approval event.

## Phase 3 implementation checklist

- [ ] Versioned WebSocket handshake and protocol negotiation.
- [ ] Pairing, expiry, revocation and device list.
- [ ] TLS and network-scope warnings.
- [ ] Reconnect/resume and backpressure.
- [ ] Task monitor with plans, logs, diffs and pending approvals.
- [ ] Push notifications for approval requests and task completion.
- [ ] Tests for replay, revoked tokens, wrong device, stale approvals and malformed events.
