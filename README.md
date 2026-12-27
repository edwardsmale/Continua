# Continua

A beat-matching music player that runs in the browser, for the audio files on the visitor's own
computer: a library, a queue and playlists, with each track mixed into the next in time.  The files
are read and analysed in the browser and never leave the computer.

It's an ASP.NET Core site with a single page, built with [Ren](https://www.nuget.org/packages/Ren).

- `Views/Home/Index.cshtml`: the page
- `wwwroot/js/continua/`: the player
  - `continua-core.js`: storage, tags, the library, analysis, playlists and test cases
  - `continua-downbeats.js`: which beats are downbeats, and moving them and the phrases by hand
  - `continua-player.js`: playing and mixing
  - `continua-waveform-style.js`: the waveforms' height and lines' styles, and the menu to change them
  - `continua-ui.js`: the page's visualisations and windows
  - `continua-analysis.js`: finds the beats, downbeats, phrases and mix points, on a worker
  - `continua-library-export.js` and `continua-library-import.js`: move a library, with its playlists,
    analyses and test cases, to another browser or site through a file

When the analysis changes, `VERSION` must be raised in both `continua-analysis.js` and
`Continua.Analyser` in `continua-core.js`.

## Running and publishing

`dotnet run` serves it at http://localhost:5094.  `Publish.bat` publishes it to `C:\inetpub\Continua`.

It's served at https://www.continuamusic.com by the IIS site Continua.  Its other addresses redirect there
(see `appsettings.Production.json`), and win-acme renews its certificate.  It needs an app pool of its own, with "No Managed Code", which can modify `C:\inetpub\ContinuaShadowCopy`.

A browser keeps each site's data apart, so a library doesn't follow the player to another domain: it's
exported from one and imported into the other, where the music folders have to be chosen again.
