const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const crypto = require("crypto");

const app = express();
const server = http.createServer(app);
const io = new Server(server);
const PORT = process.env.PORT || 3000;

app.use(express.static("public"));
app.get("/health", (_req, res) => res.json({ ok: true, app: "Noxel Meet" }));

// In-memory room directory: rooms disappear when the server restarts.
const rooms = new Map();

function makeCode() {
  return crypto.randomBytes(3).toString("hex").toUpperCase();
}
function publicRoomList() {
  return [...rooms.entries()]
    .filter(([, room]) => room.visibility === "public")
    .map(([code, room]) => ({
      code, title: room.title, host: room.hostName, count: room.members.size
    }));
}
function roomMembers(code) {
  const room = rooms.get(code);
  if (!room) return [];
  return [...room.members.values()].map(({ id, name, role }) => ({ id, name, role }));
}

io.on("connection", socket => {
  socket.on("list-public-rooms", () => socket.emit("public-rooms", publicRoomList()));

  socket.on("create-room", (payload, done) => {
    const name = String(payload?.name || "Teacher").trim().slice(0, 32);
    const title = String(payload?.title || "Untitled class").trim().slice(0, 64);
    const visibility = payload?.visibility === "public" ? "public" : "private";
    let code = makeCode();
    while (rooms.has(code)) code = makeCode();
    rooms.set(code, { title, visibility, hostId: socket.id, hostName: name, members: new Map() });
    joinRoom(socket, code, name, "host", done);
    io.emit("public-rooms", publicRoomList());
  });

  socket.on("join-room", (payload, done) => {
    const code = String(payload?.code || "").trim().toUpperCase();
    const name = String(payload?.name || "Guest").trim().slice(0, 32);
    const room = rooms.get(code);
    if (!room) return done?.({ ok: false, error: "Class not found. Check the code and try again." });
    if (room.visibility === "private" && payload?.invite !== code) {
      return done?.({ ok: false, error: "This is a private class. Use its invitation code." });
    }
    joinRoom(socket, code, name, "student", done);
    io.emit("public-rooms", publicRoomList());
  });

  socket.on("signal", ({ to, data }) => {
    if (to && data) io.to(to).emit("signal", { from: socket.id, data });
  });

  socket.on("chat-message", ({ code, message }) => {
    const room = rooms.get(code);
    if (!room || !room.members.has(socket.id)) return;
    const clean = String(message || "").trim().slice(0, 500);
    if (!clean) return;
    io.to(code).emit("chat-message", {
      name: room.members.get(socket.id).name,
      message: clean,
      time: new Date().toISOString()
    });
  });

  socket.on("host-action", ({ code, target, action }) => {
    const room = rooms.get(code);
    if (!room || room.hostId !== socket.id || !room.members.has(target)) return;
    if (action === "remove") {
      io.to(target).emit("removed-from-class");
      const targetSocket = io.sockets.sockets.get(target);
      if (targetSocket) targetSocket.leave(code);
      room.members.delete(target);
      io.to(code).emit("members", roomMembers(code));
      io.to(code).emit("peer-left", { id: target });
      io.emit("public-rooms", publicRoomList());
    }
  });

  socket.on("leave-room", () => leaveRoom(socket));

  socket.on("disconnect", () => leaveRoom(socket));
});

function joinRoom(socket, code, name, role, done) {
  const room = rooms.get(code);
  if (!room) return done?.({ ok: false, error: "Class no longer exists." });
  const existing = [...room.members.values()].find(m => m.name.toLowerCase() === name.toLowerCase());
  let finalName = name || "Guest";
  if (existing) finalName = `${finalName} (${Math.floor(Math.random() * 90 + 10)})`;
  socket.join(code);
  room.members.set(socket.id, { id: socket.id, name: finalName, role });
  socket.data.roomCode = code;
  socket.data.userName = finalName;
  socket.data.role = role;
  socket.emit("room-info", { code, title: room.title, visibility: room.visibility, hostId: room.hostId });
  socket.emit("members", roomMembers(code));
  socket.to(code).emit("peer-joined", { id: socket.id, name: finalName });
  io.to(code).emit("members", roomMembers(code));
  done?.({ ok: true, code, name: finalName, role });
}

function leaveRoom(socket) {
  const code = socket.data.roomCode;
  if (!code) return;
  const room = rooms.get(code);
  socket.leave(code);
  socket.to(code).emit("peer-left", { id: socket.id });
  if (room) {
    room.members.delete(socket.id);
    if (room.hostId === socket.id) {
      // If the teacher leaves, close the class for everyone.
      io.to(code).emit("class-closed");
      for (const id of room.members.keys()) {
        const s = io.sockets.sockets.get(id);
        if (s) { s.leave(code); delete s.data.roomCode; }
      }
      rooms.delete(code);
    } else if (room.members.size === 0) {
      rooms.delete(code);
    }
    if (rooms.has(code)) io.to(code).emit("members", roomMembers(code));
  }
  delete socket.data.roomCode;
  io.emit("public-rooms", publicRoomList());
}

server.listen(PORT, () => {
  console.log(`Noxel Meet is running at http://localhost:${PORT}`);
});
