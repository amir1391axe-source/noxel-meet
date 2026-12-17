# Mythoria Meeting — MVP 1.0

A minimal virtual-classroom web app with public/private rooms, room codes, live video/audio (WebRTC), chat, participant list, teacher removal controls, and screen sharing.

## Requirements
- Node.js 18 or newer
- A modern browser (Chrome, Edge, Firefox or Safari)
- Camera/microphone permissions

## Run locally
1. Extract the ZIP.
2. Open a terminal in the `NoxelMeet` folder.
3. Run:
   ```bash
   npm install
   npm start
   ```
4. Open `http://localhost:3000`.

For testing with two or more people, open the site in multiple browser windows or on devices connected to the same network. For other devices, use your computer's local IP and allow port 3000 through the firewall.

## Important deployment notes
- Camera/microphone access requires `localhost` or a secure HTTPS origin. For internet use, deploy behind HTTPS.
- This MVP uses in-memory room state: rooms disappear when the server restarts.
- Public rooms are visible to anyone visiting the site. Private rooms require the room code.
- WebRTC uses public STUN servers. Some networks require a TURN server for reliable connections; add a TURN service before production use.
- Mesh video is intended for small classes (roughly 2–5 participants depending on devices/network). Larger classes should use an SFU service such as LiveKit, mediasoup, or Janus.
- This is an MVP, not a production-ready school platform. It does not yet include accounts, persistent database, attendance reports, moderation logs, encryption key management, or abuse reporting.
- Teacher is the room creator. If the teacher leaves, the class closes.

## Project structure
- `server.js` — Express + Socket.IO signaling and room management
- `public/index.html` — app layout
- `public/style.css` — responsive minimal design
- `public/app.js` — browser behavior and WebRTC peer connections

## Suggested next version
Add Supabase authentication and database, teacher/student profiles, attendance, class scheduling, persistent room history, and a production SFU video backend.
