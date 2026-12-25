import { useCallback, useEffect, useRef, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Link } from 'react-router-dom';
import { useMeQuery, usePlayedMutation } from '../store/api.js';
import { closeSpotify, currentTrack, cycleRepeat, follow, next, previous, setPlaying, toggleShuffle } from '../store/player.js';
import { controlRoom, isGuest, isHost, livePosition } from '../store/room.js';
import { TrackCover } from './Cover.jsx';
import { Icon } from './Icon.jsx';
import { clock, LikeButton } from './Tracks.jsx';

const COUNTS_AS_PLAY = 15; // seconds
const MAX_DRIFT = 0.6; // a guest further off than this jumps back in step

function readVolume() {
  try {
    const saved = Number(localStorage.getItem('volume') ?? 0.8);
    return saved >= 0 && saved <= 1 ? saved : 0.8;
  } catch {
    return 0.8;
  }
}

function Wave({ track, position, seek, locked }) {
  const share = position / track.duration;
  return (
    <div className="wave">
      <svg viewBox={`0 0 ${track.peaks.length * 4} 40`} preserveAspectRatio="none" aria-hidden="true">
        {track.peaks.map((p, i) => {
          const h = Math.max(2, p * 0.38);
          return <rect key={i} x={i * 4} y={20 - h / 2} width="2.600" height={h} className={i / track.peaks.length < share ? 'played' : ''} />;
        })}
      </svg>
      <input type="range" min="0" max={track.duration} step="0.1" value={position} disabled={locked}
        aria-label="Position in song" aria-valuetext={`${clock(position)} of ${clock(track.duration)}`} onChange={(e) => seek(Number(e.target.value))} />
    </div>
  );
}

export function Player() {
  const audio = useRef(null);
  const dispatch = useDispatch();
  const track = useSelector(currentTrack);
  const { playing, repeat, shuffle, spotify } = useSelector((s) => s.player);
  const { room, offset } = useSelector((s) => s.room);
  const host = useSelector(isHost);
  const guest = useSelector(isGuest);
  const { data: user } = useMeQuery();
  const [played] = usePlayedMutation();
  const [position, setPosition] = useState(0);
  const [volume, setVolume] = useState(readVolume);
  const [problem, setProblem] = useState('');
  const counted = useRef(null);
  const src = track?.audio;

  const start = useCallback(() => {
    audio.current.play().then(() => setProblem(''), (err) => {
      if (err.name === 'AbortError') return; // a newer track or a pause took over
      if (err.name === 'NotAllowedError') setProblem('Your browser is waiting for a tap before it plays sound.');
      else dispatch(setPlaying(false));
    });
  }, [dispatch]);

  useEffect(() => {
    if (!src) return;
    audio.current.src = src;
    counted.current = null;
    setPosition(0);
    setProblem('');
  }, [src]);
  useEffect(() => {
    if (!src) return;
    if (playing) start();
    else audio.current.pause();
  }, [playing, src, start]);
  useEffect(() => {
    audio.current.volume = volume;
    try { localStorage.setItem('volume', volume); } catch { /* fine without it */ }
  }, [volume]);

  // Guest: play what the host plays, and stay in step with it.
  useEffect(() => {
    if (guest && room.track) dispatch(follow({ track: room.track, playing: room.playing }));
  }, [guest, room, dispatch]);
  const align = useCallback(() => {
    if (!guest || !room.track || audio.current.readyState < 1) return;
    const target = livePosition(room, offset);
    if (Math.abs(audio.current.currentTime - target) > MAX_DRIFT) audio.current.currentTime = target;
  }, [guest, room, offset]);
  useEffect(() => {
    align();
    const timer = setInterval(align, 3000);
    return () => clearInterval(timer);
  }, [align]);

  // Host: tell the room about every play, pause and jump, and check in now and then.
  const id = track?.id;
  const report = useCallback(() => {
    const a = audio.current;
    if (host && id && !a.ended) dispatch(controlRoom({ track: id, playing: !a.paused, position: a.currentTime }));
  }, [host, id, dispatch]);
  useEffect(() => {
    if (!host) return undefined;
    report();
    const timer = setInterval(report, 10_000);
    return () => clearInterval(timer);
  }, [host, report]);

  const seek = useCallback((to) => {
    audio.current.currentTime = to;
    setPosition(to);
  }, []);
  const back = useCallback(() => {
    if (audio.current.currentTime > 3) seek(0);
    else dispatch(previous());
  }, [dispatch, seek]);

  function onTime() {
    const a = audio.current;
    setPosition(a.currentTime);
    if (user && !a.paused && counted.current !== id && a.currentTime >= COUNTS_AS_PLAY) {
      counted.current = id;
      played(id);
    }
  }
  function onEnded() {
    if (guest) return;
    if (repeat === 'one' || (repeat === 'all' && !hasMore)) {
      seek(0);
      start();
    }
    if (repeat !== 'one') dispatch(next());
  }
  const hasMore = useSelector((s) => s.player.queue.length > 1);

  useEffect(() => {
    const onKey = (e) => {
      if (e.code !== 'Space' || guest || e.target.closest('input, textarea, select, button, a, summary')) return;
      e.preventDefault();
      dispatch(setPlaying(audio.current.paused));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dispatch, guest]);

  // Lock screen and headphone buttons.
  useEffect(() => {
    const media = navigator.mediaSession;
    if (!media || !track) return;
    media.metadata = new MediaMetadata({ title: track.title, artist: track.artist });
    const actions = { play: () => dispatch(setPlaying(true)), pause: () => dispatch(setPlaying(false)), nexttrack: () => dispatch(next()), previoustrack: back };
    for (const [name, run] of Object.entries(actions)) media.setActionHandler(name, guest ? null : run);
  }, [track, guest, dispatch, back]);

  return (
    <>
      <audio ref={audio} preload="auto" onTimeUpdate={onTime} onEnded={onEnded} onPlaying={report} onPause={report} onSeeked={report}
        onLoadedMetadata={align} onError={() => src && setProblem('This track could not be loaded.')} />
      {spotify && (
        <aside className="embed" aria-label="Spotify player">
          <iframe title={`${spotify.title} on Spotify`} src={`https://open.spotify.com/embed/track/${spotify.spotifyId}`} height="152" allow="autoplay; encrypted-media" />
          <button className="icon" aria-label="Close Spotify player" onClick={() => dispatch(closeSpotify())}><Icon name="close" /></button>
        </aside>
      )}
      {track && (
        <footer className="player" aria-label="Player">
          <div className="now"><TrackCover track={track} /><span className="names"><strong>{track.title}</strong><small>{track.artist}</small></span><LikeButton track={track} /></div>
          <div className="buttons">
            {!guest && <button className="icon extra" aria-pressed={shuffle} aria-label="Shuffle" onClick={() => dispatch(toggleShuffle())}><Icon name="shuffle" size={20} /></button>}
            {!guest && <button className="icon" aria-label="Previous" onClick={back}><Icon name="previous" /></button>}
            {guest
              ? <Link className="led" to={`/room/${room.code}`}>In sync with {room.members.find((m) => m.id === room.host)?.name}</Link>
              : <button className="icon main" aria-label={playing ? 'Pause' : 'Play'} onClick={() => dispatch(setPlaying(!playing))}><Icon name={playing ? 'pause' : 'play'} size={24} /></button>}
            {!guest && <button className="icon" aria-label="Next" onClick={() => dispatch(next())}><Icon name="next" /></button>}
            {!guest && (
              <button className="icon extra" aria-pressed={repeat !== 'off'} aria-label={`Repeat: ${repeat}`} onClick={() => dispatch(cycleRepeat())}>
                <Icon name="repeat" size={20} />{repeat === 'one' && <b>1</b>}
              </button>
            )}
          </div>
          <div className="time"><span>{clock(position)}</span><Wave track={track} position={position} seek={seek} locked={guest} /><span>{clock(track.duration)}</span></div>
          <label className="volume"><Icon name="volume" size={20} /><input type="range" min="0" max="1" step="0.01" value={volume} aria-label="Volume" onChange={(e) => setVolume(Number(e.target.value))} /></label>
          {problem && <p role="alert">{problem} {problem.includes('tap') && <button className="link" onClick={start}>Play sound</button>}</p>}
        </footer>
      )}
    </>
  );
}
