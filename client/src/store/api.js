import { createApi, fetchBaseQuery } from '@reduxjs/toolkit/query/react';

const list = (r) => r.tracks;
export const api = createApi({
  baseQuery: fetchBaseQuery({ baseUrl: '/api' }),
  tagTypes: ['Session', 'Playlists', 'Playlist', 'Taste'],
  endpoints: (build) => ({
    config: build.query({ query: () => '/config' }),
    me: build.query({ query: () => '/auth/me', transformResponse: (r) => r.user, providesTags: ['Session'] }),
    signIn: build.mutation({
      query: ({ mode, ...body }) => ({ url: `/auth/${mode}`, method: 'POST', body }),
      invalidatesTags: (_r, error) => (error ? [] : ['Session', 'Playlists', 'Playlist', 'Taste']),
    }),
    signOut: build.mutation({ query: () => ({ url: '/auth/logout', method: 'POST' }) }),
    tracks: build.query({ query: (params) => ({ url: '/tracks', params }), transformResponse: list }),
    genres: build.query({ query: () => '/genres', transformResponse: (r) => r.genres }),
    spotifySearch: build.query({ query: (q) => ({ url: '/spotify/search', params: { q } }), transformResponse: list }),
    home: build.query({ query: () => '/me/home', providesTags: ['Taste'] }),
    likes: build.query({ query: () => '/me/likes', transformResponse: list, providesTags: ['Taste'] }),
    like: build.mutation({
      query: ({ id, on }) => ({ url: `/me/likes/${id}`, method: on ? 'PUT' : 'DELETE' }),
      invalidatesTags: ['Session', 'Taste'],
    }),
    played: build.mutation({ query: (track) => ({ url: '/me/plays', method: 'POST', body: { track } }) }),
    playlists: build.query({ query: () => '/playlists', providesTags: ['Playlists'] }),
    playlist: build.query({ query: (id) => `/playlists/${id}`, providesTags: ['Playlist'] }),
    createPlaylist: build.mutation({
      query: (body) => ({ url: '/playlists', method: 'POST', body }),
      transformResponse: (r) => r.playlist,
      invalidatesTags: ['Playlists'],
    }),
    editPlaylist: build.mutation({
      query: ({ id, ...body }) => ({ url: `/playlists/${id}`, method: 'PATCH', body }),
      invalidatesTags: ['Playlists', 'Playlist'],
    }),
    deletePlaylist: build.mutation({ query: (id) => ({ url: `/playlists/${id}`, method: 'DELETE' }), invalidatesTags: ['Playlists', 'Taste'] }),
    addTrack: build.mutation({
      query: ({ id, ...body }) => ({ url: `/playlists/${id}/tracks`, method: 'POST', body }),
      invalidatesTags: (_r, error) => (error ? [] : ['Playlists', 'Playlist', 'Taste']),
    }),
    removeTrack: build.mutation({
      query: ({ id, track }) => ({ url: `/playlists/${id}/tracks/${track}`, method: 'DELETE' }),
      invalidatesTags: ['Playlists', 'Playlist', 'Taste'],
    }),
    reorder: build.mutation({
      query: ({ id, tracks }) => ({ url: `/playlists/${id}/order`, method: 'PUT', body: { tracks: tracks.map((t) => t.id) } }),
      // Shows the new order at once, and puts the old one back if saving fails.
      async onQueryStarted({ id, tracks }, { dispatch, queryFulfilled }) {
        const patch = dispatch(api.util.updateQueryData('playlist', id, (draft) => { draft.playlist.tracks = tracks; }));
        await queryFulfilled.catch(patch.undo);
      },
      invalidatesTags: (_r, error) => (error ? ['Playlist'] : []),
    }),
  }),
});

export const {
  useConfigQuery, useMeQuery, useSignInMutation, useSignOutMutation, useTracksQuery, useGenresQuery, useSpotifySearchQuery,
  useHomeQuery, useLikesQuery, useLikeMutation, usePlayedMutation, usePlaylistsQuery, usePlaylistQuery, useCreatePlaylistMutation,
  useEditPlaylistMutation, useDeletePlaylistMutation, useAddTrackMutation, useRemoveTrackMutation, useReorderMutation,
} = api;

export const errorText = (error) =>
  error?.data?.error ?? 'We could not reach the server. Check your connection and try again.';
