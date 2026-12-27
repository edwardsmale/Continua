# Continua

A beat-matching music player that runs in the browser, for the audio files on the visitor's own
computer: a library, a queue and playlists, with each track mixed into the next in time.  The files
are read and analysed in the browser and never leave the computer.

It's an ASP.NET Core site with a single page, built with [Ren](https://www.nuget.org/packages/Ren).

- `Views/Home/Index.cshtml`: the page
- `wwwroot/js/continua/`: the player
  - `continua-core.js`: storage, tags, the library, analysis, playlists and test cases
  - `continua-player.js`: playing and mixing
  - `continua-ui.js`: the page's visualisations and windows
  - `continua-analysis.js`: finds the beats, downbeats, phrases and mix points, on a worker
  - `continua-earlier-data.js`: copies what was kept in the browser under the player's earlier name

When the analysis changes, `VERSION` must be raised in both `continua-analysis.js` and
`Continua.Analyser` in `continua-core.js`.

## Running and publishing

`dotnet run` serves it at http://localhost:5094.  `Publish.bat` publishes it to `C:\inetpub\Continua`.

It works both at the root of a site and in a folder of one, as an IIS application.  It needs an app
pool of its own, with "No Managed Code", which can modify `C:\inetpub\ContinuaShadowCopy`.

A browser keeps each site's data apart, so libraries, playlists, analyses and test cases don't
follow the player to another domain.  Only test cases can be exported and imported.
