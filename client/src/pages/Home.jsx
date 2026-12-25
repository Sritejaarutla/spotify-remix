import { Link } from 'react-router-dom';
import { Cover } from '../components/Cover.jsx';
import { Loading, Problem } from '../components/Shell.jsx';
import { TrackList, TrackTiles } from '../components/Tracks.jsx';
import { errorText, useHomeQuery, useMeQuery, usePlaylistsQuery, useTracksQuery } from '../store/api.js';

export function Home() {
  const { data: user } = useMeQuery();
  const { data: mine } = useHomeQuery(undefined, { skip: !user, refetchOnMountOrArgChange: true });
  const { data: lists } = usePlaylistsQuery();
  const popular = useTracksQuery({});
  if (popular.isLoading) return <Loading />;
  if (popular.error) return <Problem text={errorText(popular.error)} retry={popular.refetch} />;
  return (
    <div className="page">
      <h1>{user ? `Hello, ${user.name.split(' ')[0]}` : 'Press play on something new'}</h1>
      {user && mine && (mine.recommended.length
        ? <section><h2>Picked for you</h2><TrackTiles tracks={mine.recommended} /></section>
        : <p>Like a track or play one through, and picks for you will show up here.</p>)}
      {!!mine?.recent.length && <section><h2>Played recently</h2><TrackTiles tracks={mine.recent} /></section>}
      {!!lists?.shared.length && (
        <section><h2>Shared playlists</h2>
          <div className="lists">
            {lists.shared.map((p) => (
              <Link key={p.id} to={`/playlist/${p.id}`}><Cover seed={p.name} />
                <span><strong>{p.name}</strong><small>{p.description || `By ${p.ownerName}`}</small><small>{p.count} {p.count === 1 ? 'track' : 'tracks'}</small></span></Link>
            ))}
          </div>
        </section>
      )}
      <section><h2>Most played</h2><TrackList tracks={popular.data.slice(0, 10)} /></section>
    </div>
  );
}
