import { useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Link, NavLink, useNavigate, useSearchParams } from 'react-router-dom';
import { errorText, useCreatePlaylistMutation, useMeQuery, usePlaylistsQuery, useSignOutMutation } from '../store/api.js';
import { setNotice } from '../store/room.js';
import { Cover } from './Cover.jsx';

export const Loading = () => <p className="note" role="status">Loading…</p>;
export const Problem = ({ text, retry }) => (
  <div className="note" role="alert"><p>{text}</p>{retry && <button className="btn" onClick={retry}>Try again</button>}</div>
);

export function Sidebar() {
  const { data: user, isLoading } = useMeQuery();
  const { data: lists } = usePlaylistsQuery();
  const [create, creating] = useCreatePlaylistMutation();
  const [signOut] = useSignOutMutation();
  const room = useSelector((s) => s.room.room);
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const q = params.get('q') ?? '';
  const [text, setText] = useState(q);
  useEffect(() => setText(q), [q]);

  async function newPlaylist() {
    const { data, error } = await create({ name: `Playlist ${(lists?.mine.length ?? 0) + 1}` });
    if (error) dispatch(setNotice(errorText(error)));
    else navigate(`/playlist/${data.id}`);
  }
  return (
    <aside className="side">
      <Link to="/" className="brand"><img src="/icon.svg" alt="" width="32" height="32" /><span>Spotify Remix</span></Link>
      <form role="search" onSubmit={(e) => { e.preventDefault(); navigate(`/search?q=${encodeURIComponent(text.trim())}`); }}>
        <input type="search" value={text} onChange={(e) => setText(e.target.value)} maxLength="80" placeholder="Song, artist or mood" aria-label="Search music" />
      </form>
      <nav>
        <NavLink to="/" end>Home</NavLink>
        <NavLink to="/search">Library</NavLink>
        {user && <NavLink to="/likes">Liked</NavLink>}
        <NavLink to={room ? `/room/${room.code}` : '/room'}>Listen together{room && <i>{room.members.length}</i>}</NavLink>
      </nav>
      {user && (
        <section className="mine"><h2>Your playlists</h2>
          {lists?.mine.map((p) => <NavLink key={p.id} to={`/playlist/${p.id}`}><Cover seed={p.id} />{p.name}</NavLink>)}
          <button className="btn quiet" onClick={newPlaylist} disabled={creating.isLoading}>New playlist</button>
        </section>
      )}
      <div className="account">
        {!isLoading && (user
          ? <button className="link" onClick={() => signOut().unwrap().then(() => window.location.assign('/'), () => {})}>Sign out</button>
          : <Link className="btn" to="/sign-in">Sign in</Link>)}
      </div>
    </aside>
  );
}

export function Notice() {
  const notice = useSelector((s) => s.room.notice);
  const dispatch = useDispatch();
  useEffect(() => {
    if (!notice) return undefined;
    const timer = setTimeout(() => dispatch(setNotice('')), 4000);
    return () => clearTimeout(timer);
  }, [notice, dispatch]);
  return <div className="notice" role="status">{notice && <p>{notice}</p>}</div>;
}
