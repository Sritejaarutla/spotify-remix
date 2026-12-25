import { useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useNavigate, useParams } from 'react-router-dom';
import { TrackCover } from '../components/Cover.jsx';
import { TrackList } from '../components/Tracks.jsx';
import { useTracksQuery } from '../store/api.js';
import { enterRoom, isHost, leaveRoom, setNotice } from '../store/room.js';

export function Room() {
  const { code } = useParams();
  const { room, me, online } = useSelector((s) => s.room);
  const host = useSelector(isHost);
  const { data: tracks = [] } = useTracksQuery({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const dispatch = useDispatch();
  const navigate = useNavigate();

  async function enter(target) {
    setBusy(true);
    setError('');
    const result = await dispatch(enterRoom(target));
    setBusy(false);
    if (result.error) setError(result.error);
    else navigate(`/room/${result.code}`, { replace: true });
  }
  if (!room || (code && room.code !== code.toUpperCase())) {
    return (
      <div className="page">
        <h1>Listen together</h1>
        <p className="lead">One person picks the music and everyone hears the same moment, wherever they are.</p>
        <div className="split">
          <form onSubmit={(e) => { e.preventDefault(); enter(new FormData(e.target).get('code').trim()); }}>
            <h2>{code ? 'You are invited' : 'Join a room'}</h2>
            <label>Room code<input name="code" className="code" defaultValue={code ?? ''} required minLength="6" maxLength="6" autoComplete="off" autoCapitalize="characters" /></label>
            <button className="btn" disabled={busy}>Join and listen</button>
          </form>
          {!code && <div><h2>Start your own</h2><p>You control the music. Share the code, and guests can suggest tracks.</p><button className="btn quiet" disabled={busy} onClick={() => enter()}>Start a room</button></div>}
        </div>
        {error && <p className="error" role="alert">{error}</p>}
      </div>
    );
  }
  const copy = () => navigator.clipboard?.writeText(window.location.href)
    .then(() => dispatch(setNotice('Invite link copied')), () => dispatch(setNotice('Copy the address from your browser')));
  return (
    <div className="page">
      <header className="room-head">
        <div><p>Room code</p><h1 className="code">{room.code}</h1>
          <div className="actions"><button className="btn" onClick={copy}>Copy invite link</button><button className="btn quiet" onClick={() => { dispatch(leaveRoom()); navigate('/room'); }}>Leave room</button></div>
        </div>
        <div className="playing">
          {room.track ? <><TrackCover track={room.track} /><p><strong>{room.track.title}</strong><br />{room.track.artist}{!room.playing && ', paused'}</p></>
            : <p>{host ? 'Pick a track below and it starts for everyone.' : 'Waiting for the host to pick a track.'}</p>}
        </div>
      </header>
      {!online && <p className="error" role="status">Connection lost. Getting you back in…</p>}
      <section><h2>Here now</h2>
        <ul className="people">{room.members.map((m) => <li key={m.id}>{m.name}{m.id === me && ' (you)'}{m.id === room.host && <b>Host</b>}</li>)}</ul>
      </section>
      <section><h2>{host ? 'Pick a track' : 'Suggest a track to the host'}</h2><TrackList tracks={tracks} /></section>
    </div>
  );
}
