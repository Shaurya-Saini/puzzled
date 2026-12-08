import { useEffect, useState } from "react";
import Home from "./Home.jsx";
import Game from "./Game.jsx";
import { socket } from "./socket.js";

export default function App() {
  const [connected, setConnected] = useState(socket.connected);
  const [session, setSession] = useState(null); // { room, me } once in a room

  useEffect(() => {
    const onConnect = () => setConnected(true);
    const onDisconnect = () => setConnected(false);
    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);
    return () => {
      socket.off("connect", onConnect);
      socket.off("disconnect", onDisconnect);
    };
  }, []);

  if (session) {
    return (
      <Game
        initialRoom={session.room}
        onLeave={() => setSession(null)}
      />
    );
  }

  return <Home connected={connected} onEnter={(room) => setSession({ room })} />;
}
