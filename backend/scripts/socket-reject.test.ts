import { io } from "socket.io-client";

const cases: [string, Record<string, unknown>][] = [
  ["no token", {}],
  ["garbage token", { token: "garbage" }],
];

for (const [name, auth] of cases) {
  const socket = io("http://127.0.0.1:5000", { auth, reconnection: false });

  socket.on("connect", () => {
    console.log(` ${name}: CONNECTED (auth is NOT working)`);
    socket.disconnect();
  });
  socket.on("connect_error", (e) => {
    console.log(` ${name}: rejected with "${e.message}"`);
  });
}