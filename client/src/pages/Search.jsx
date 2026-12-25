import { useSearchParams } from 'react-router-dom';
import { Loading, Problem } from '../components/Shell.jsx';
import { TrackList } from '../components/Tracks.jsx';
import { errorText, useConfigQuery, useGenresQuery, useMeQuery, useSpotifySearchQuery, useTracksQuery } from '../store/api.js';

export function Search() {
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const genre = params.get('genre') ?? '';
  const { data: genres = [] } = useGenresQuery();
  const { data: tracks, error, isLoading, refetch } = useTracksQuery({ q, genre });
  const { data: config } = useConfigQuery();
  const { data: user } = useMeQuery();
  const spotify = useSpotifySearchQuery(q, { skip: !config?.spotify || !user || !q });
  const pick = (g) => setParams({ ...(q && { q }), ...(g !== genre && { genre: g }) });
  return (
    <div className="page">
      <h1>{q ? `Results for “${q}”` : 'Library'}</h1>
      <div className="chips" role="group" aria-label="Genre">
        {genres.map((g) => <button key={g} aria-pressed={g === genre} onClick={() => pick(g)}>{g}</button>)}
      </div>
      {isLoading && <Loading />}
      {error && <Problem text={errorText(error)} retry={refetch} />}
      {tracks && (tracks.length ? <TrackList tracks={tracks} /> : <p>Nothing in the library matches. Try a mood, like mellow or driving.</p>)}
      {config?.spotify && q && (
        <section><h2>From Spotify</h2>
          {!user && <p>Sign in to search Spotify too.</p>}
          {spotify.isFetching && <Loading />}
          {spotify.error && <p className="error">{errorText(spotify.error)}</p>}
          {spotify.currentData && <TrackList tracks={spotify.currentData} />}
        </section>
      )}
    </div>
  );
}
