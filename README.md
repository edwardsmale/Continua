<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="wwwroot/images/continua-logo-dark.svg">
    <img src="wwwroot/images/continua-logo.svg" alt="Continua" width="480">
  </picture>
</h1>

Press play, your music collection as one continual mix.  No fiddly controls and no DJ experience necessary.

Continua works out how to blend your music together like a pro.  Just pick your mood and go.

Put it on for a party, a run, or an evening in the kitchen.  Queue up what you fancy next, or give it a whole playlist
and let it find an order that flows.  Or just choose a style of music or vibe.

Continua lives at **[www.continuamusic.com](https://www.continuamusic.com)**.  No install needed.
It plays the music files already on your computer.  They're read only by your web browser - no files are uploaded.

## Features

- **Library**: add music folders, and search their tracks by title, artist, album, genre or tempo (such as `120-128`).
- **Analysis**: each track's tempo, beats, downbeats, phrases, and best places to mix in and out are found in the
  background, and kept, so that it's only done once.
- **Mixing**: tracks whose tempos are within 8% of each other (or of half or double) are beat-matched, phrase to
  phrase, with the bass swapped from one to the other half way.  Others change with an echo, a brake or a fade.
- **Queue and playlists**: choose what's next, or have a list played in a random order that mixes well.
- **Waveforms**: coloured by phrase, with a close-up of the beats around the playhead.  Right-click one to change its
  height, and the lines' colours, opacity and thickness.
- **Corrections**: in the Analysis window, hear a track's beats as clicks over it, and move its downbeats, phrases and
  mix points if they're wrong.
- **Export and import**: move a library, with its playlists, analyses and test cases, to another browser or computer.

It reads MP3, M4A, AAC, FLAC, WAV, Ogg, Opus, WebM and AIFF files, where the browser can play them.

### Browsers

Chrome and Edge work best, as they can remember your music folders between visits.  In browsers without the File
System Access API, the folders have to be chosen again on each visit.

Everything Continua keeps is in the browser's IndexedDB, which is separate for each site and browser.  To move a
library, export it from one and import it into the other, then choose the music folders again there.

## Running it

You need the .NET 11 SDK.

```
dotnet run
```

It's then at http://localhost:5094.  There's no database, and nothing to configure.

## How it's made

It's an ASP.NET Core site with a single page, built with [Ren](https://www.nuget.org/packages/Ren).  The server only
serves the page: all the rest is JavaScript, in `wwwroot/js/continua/`.

| File | What it does |
| --- | --- |
| `continua-core.js` | Storage, tags, the library, the background analysis, playlists and test cases |
| `continua-analysis.js` | Finds the beats, downbeats, phrases and mix points, on a worker (`continua-analysis-worker.js`) |
| `continua-downbeats.js` | Which beats are downbeats, and moving them and the phrases by hand |
| `continua-player.js` | Playing and mixing, with the Web Audio API |
| `continua-ui.js` | The page's visualisations and windows |
| `continua-waveform-style.js` | The waveforms' height, their lines' styles, and the menu to change them |
| `continua-library-export.js`, `continua-library-import.js` | Writing a library to a file, and reading it back |

The page is `Views/Home/Index.cshtml`, and `Program.cs` lists the scripts that are bundled for it.

### The analysis

1. The track's spectrum is measured every few milliseconds.
2. The whole-number tempo that best fits the bass's rises is found, then the beats, a few at a time, by fitting a
   start and a beat length to them.
3. The beats are moved onto the kick drum's attacks.  A quiet intro follows the main section's tempo, if that fits.
4. Downbeats and phrases are placed where the music changes most.  Phrases are 4 bars (16 beats), but the analysis
   looks for clear signs of a shorter or longer one, or of a bar cut to half, and carries on from there.
5. The mix-in and mix-out are chosen from the phrases near the start and end.

The comments at the top of `continua-analysis.js` describe it in more detail.

### Changing the analysis

Raise `VERSION` in both `continua-analysis.js` and `Continua.Analyser` (in `continua-core.js`).  Libraries are then
analysed again, except for tracks that have been corrected by hand.

To check a change, use test cases: tracks whose beats, phrases and mix points have been checked by ear and saved from
the Analysis window.  The Test cases window runs them against the analysis as it is now, and shows what it gets right.

## Publishing

`Publish.bat` publishes the site from `C:\Continua` to `C:\inetpub\Continua`, where IIS serves it.  It can be run
while the site is up, as IIS runs it from a shadow copy.  The app pool needs "No Managed Code", and permission to modify
`C:\inetpub\ContinuaShadowCopy`.

The site's other addresses redirect to its main one, as set in `appsettings.Production.json`.
