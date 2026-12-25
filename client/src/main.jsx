import '@fontsource-variable/familjen-grotesk';
import { StrictMode, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { Provider } from 'react-redux';
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Player } from './components/Player.jsx';
import { Notice, Sidebar } from './components/Shell.jsx';
import { Home } from './pages/Home.jsx';
import { Likes, Playlist } from './pages/Playlist.jsx';
import { Room } from './pages/Room.jsx';
import { Search } from './pages/Search.jsx';
import { SignIn } from './pages/SignIn.jsx';
import { useMeQuery } from './store/api.js';
import { store } from './store/index.js';
import './styles.css';

function Members({ children }) {
  const { data: user, isLoading } = useMeQuery();
  const { pathname } = useLocation();
  if (isLoading) return null;
  return user ? children : <Navigate to="/sign-in" state={{ from: pathname }} replace />;
}

function App() {
  const { pathname } = useLocation();
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);
  return (
    <div className="app">
      <Sidebar />
      <main>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/search" element={<Search />} />
          <Route path="/likes" element={<Members><Likes /></Members>} />
          <Route path="/playlist/:id" element={<Playlist key={pathname} />} />
          <Route path="/room/:code?" element={<Members><Room /></Members>} />
          <Route path="/sign-in" element={<SignIn />} />
          <Route path="*" element={<div className="note"><p>That page does not exist.</p><Link className="btn" to="/">Go home</Link></div>} />
        </Routes>
      </main>
      <Notice />
      <Player />
    </div>
  );
}

createRoot(document.getElementById('root')).render(
  <StrictMode><Provider store={store}><BrowserRouter><App /></BrowserRouter></Provider></StrictMode>,
);
