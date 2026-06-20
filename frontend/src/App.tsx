import { Routes, Route } from "react-router-dom";
import Login from "./pages/Login";
import Register from "./pages/Register";
import Menu from "./pages/Menu";
import MySongs from "./pages/MySongs";
import SongLobby from "./pages/SongLobby";
import SongDetail from "./pages/SongDetail";
import SongPlaying from "./pages/SongPlaying";
import SongSearch from "./pages/SongSearch";
import Feedback from "./pages/Feedback";

function App() {
  return (
    <Routes>
      <Route path="/register" element={<Register />} />
      <Route path="/login" element={<Login />} />
      <Route path="/menu" element={<Menu />} />
      <Route path="/my-songs" element={<MySongs />} />
      <Route path="/search" element={<SongSearch />} />
      <Route path="/lobby/:trackId" element={<SongLobby />} />
      <Route path="/song/:trackId" element={<SongDetail />} />
      <Route path="/sing/:trackId" element={<SongPlaying />} />
      <Route path="/feedback/:trackId" element={<Feedback />} />
    </Routes>
  );
}

export default App;
