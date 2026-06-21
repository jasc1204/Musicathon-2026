import { Routes, Route, Navigate } from "react-router-dom";
import Login from "./pages/Login";
import Register from "./pages/Register";
import Menu from "./pages/Menu";
import MySongs from "./pages/MySongs";
import SongLobby from "./pages/SongLobby";
import SongDetail from "./pages/SongDetail";
import SongPlaying from "./pages/SongPlaying";
import SongSearch from "./pages/SongSearch";
import Feedback from "./pages/Feedback";

function RootRedirect() {
  // Land returning visitors on the menu and newcomers on login. Client-side only
  // — there's no server auth in this build; this just routes the entry point so
  // the deployed site never opens to a blank screen.
  let authed = false;
  try { authed = !!localStorage.getItem("user"); } catch { /* storage blocked */ }
  return <Navigate to={authed ? "/menu" : "/login"} replace />;
}

function App() {
  return (
    <Routes>
      <Route path="/" element={<RootRedirect />} />
      <Route path="/register" element={<Register />} />
      <Route path="/login" element={<Login />} />
      <Route path="/menu" element={<Menu />} />
      <Route path="/my-songs" element={<MySongs />} />
      <Route path="/search" element={<SongSearch />} />
      <Route path="/lobby/:trackId" element={<SongLobby />} />
      <Route path="/song/:trackId" element={<SongDetail />} />
      <Route path="/sing/:trackId" element={<SongPlaying />} />
      <Route path="/feedback/:trackId" element={<Feedback />} />
      <Route path="*" element={<RootRedirect />} />
    </Routes>
  );
}

export default App;
