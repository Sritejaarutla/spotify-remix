import { useRef } from 'react';
import { useDispatch } from 'react-redux';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Cover } from '../components/Cover.jsx';
import { Loading, Problem } from '../components/Shell.jsx';
import { TrackList, TrackTiles, usePlay } from '../components/Tracks.jsx';
import {
  errorText, useAddTrackMutation, useDeletePlaylistMutation, useEditPlaylistMutation, useLikesQuery, usePlaylistQuery,
  useRemoveTrackMutation, useReorderMutation,
} from '../store/api.js';
import { setNotice } from '../store/room.js';

const minutes = (tracks) => Math.max(1, Math.round(tracks.reduce((s, t) => s + t.duration, 0) / 60));

export function Playlist() {
  const { id } = useParams();
  const { data, error, isLoading } = usePlaylistQuery(id, { refetchOnMountOrArgChange: true });
  const [edit, editing] = useEditPlaylistMutation();
  const [remove] = useRemoveTrackMutation();
  const [destroy] = useDeletePlaylistMutation();
  const [reorder] = useReorderMutation();
  const [add] = useAddTrackMutation();
  const { play } = usePlay(data?.playlist.tracks ?? []);
  const form = useRef(null);
  const sure = useRef(null);
  const dispatch = useDispatch();
  const navigate = useNavigate();
  if (isLoading) return <Loading />;
  if (error) return <Problem text={errorText(error)} />;
  const { playlist, suggestions } = data;
  const { tracks, mine } = playlist;
  const tell = (result) => result.error && dispatch(setNotice(errorText(result.error)));

  function move(from, to) {
    const next = [...tracks];
    next.splice(to, 0, next.splice(from, 1)[0]);
    reorder({ id, tracks: next }).then(tell);
  }
  async function save(e) {
    e.preventDefault();
    const { name, description } = Object.fromEntries(new FormData(e.target));
    if (!(await edit({ id, name, description })).error) form.current.close();
  }
  async function share() {
    const result = await edit({ id, shared: !playlist.shared });
    if (result.error) return tell(result);
    if (playlist.shared) return dispatch(setNotice('Only you can see this playlist now'));
    const copied = await navigator.clipboard?.writeText(window.location.href).then(() => true, () => false);
    return dispatch(setNotice(copied ? 'Shared, and the link is copied' : 'Shared. Copy the address from your browser.'));
  }
  return (
    <div className="page">
      <header className="sleeve-head">
        <Cover seed={mine ? playlist.id : playlist.name} />
        <div>
          <h1>{playlist.name}</h1>
          {playlist.description && <p>{playlist.description}</p>}
          <p>{mine ? (playlist.shared ? 'Shared with anyone who has the link' : 'Only you can see this') : `By ${playlist.ownerName}`}{tracks.length > 0 && `, ${tracks.length} ${tracks.length === 1 ? 'track' : 'tracks'}, ${minutes(tracks)} min`}</p>
          <div className="actions">
            {tracks.length > 0 && <button className="btn" onClick={() => play(tracks.find((t) => t.source === 'library') ?? tracks[0])}>Play</button>}
            {mine && <button className="btn quiet" onClick={() => form.current.showModal()}>Edit</button>}
            {mine && <button className="btn quiet" onClick={share}>{playlist.shared ? 'Stop sharing' : 'Share'}</button>}
            {mine && <button className="btn quiet" onClick={() => sure.current.showModal()}>Delete</button>}
          </div>
        </div>
      </header>
      {tracks.length ? <TrackList tracks={tracks} onMove={mine ? move : null} onRemove={mine ? (track) => remove({ id, track }).then(tell) : null} />
        : <p>Nothing here yet. <Link to="/search">Browse the library</Link> and use the menu next to a track to add it.</p>}
      {suggestions.length > 0 && (
        <section><h2>Would fit right in</h2><TrackTiles tracks={suggestions} />
          <div className="actions">{suggestions.map((t) => <button key={t.id} className="btn quiet" onClick={() => add({ id, track: t.id }).then(tell)}>Add {t.title}</button>)}</div>
        </section>
      )}
      {mine && (
        <>
          <dialog ref={form} aria-label="Edit playlist">
            <form onSubmit={save} key={`${playlist.name}|${playlist.description}`}>
              <label>Name<input name="name" defaultValue={playlist.name} required maxLength="80" /></label>
              <label>Description<input name="description" defaultValue={playlist.description} maxLength="300" /></label>
              {editing.error && <p className="error" role="alert">{errorText(editing.error)}</p>}
              <div className="actions"><button className="btn" disabled={editing.isLoading}>Save</button><button type="button" className="btn quiet" onClick={() => form.current.close()}>Cancel</button></div>
            </form>
          </dialog>
          <dialog ref={sure} aria-label="Delete playlist">
            <h2>Delete {playlist.name}?</h2><p>This cannot be undone. The tracks stay in the library.</p>
            <div className="actions">
              <button className="btn" onClick={() => destroy(id).unwrap().then(() => navigate('/', { replace: true }), (err) => tell({ error: err }))}>Delete playlist</button>
              <button className="btn quiet" onClick={() => sure.current.close()}>Keep it</button>
            </div>
          </dialog>
        </>
      )}
    </div>
  );
}

export function Likes() {
  const { data: tracks, error, isLoading, refetch } = useLikesQuery();
  if (isLoading) return <Loading />;
  if (error) return <Problem text={errorText(error)} retry={refetch} />;
  return (
    <div className="page"><h1>Liked</h1>
      {tracks.length ? <TrackList tracks={tracks} /> : <p>Tap the heart on a track to keep it here. <Link to="/search">Browse the library</Link></p>}
    </div>
  );
}
