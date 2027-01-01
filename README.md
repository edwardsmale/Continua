<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="wwwroot/images/continua-logo-dark.svg">
    <img src="wwwroot/images/continua-logo.svg" alt="Continua" width="480">
  </picture>
</h1>

Press play, enjoy your music collection as one continual mix.  No fiddly controls or DJ experience necessary!
Continua works out how to blend your music together like a pro.

Perfect for a party, a run, or an evening in the kitchen.  Choose the tracks yourself, or give it a song to start
off with and let it find songs with a similar vibe.

Continua lives at **[www.continuamusic.com](https://www.continuamusic.com)**.  No install needed.

## Features

- **Library**: add music folders, and search their tracks by title, artist, album, genre or tempo (such as `120-128`).
  Duplicates (the same title, artist, album and duration) are left out.
- **Analysis**: each track's tempo, beats, downbeats, phrases, and best places to mix in and out are found in the
  background, and kept, so that it's only done once.  Tracks longer than 20 minutes aren't analysed, or shuffled.
- **Mixing**: tracks whose tempos are within 8% of each other (or of half or double) are beat-matched, phrase to
  phrase, with the bass swapped from one to the other half way.  A mix is shorter where the phrases are irregular, and twice as
  long (up to 32 bars) where they're very regular: it may then bring the next track in through a high-pass filter, by its
  stabs alone, or by cutting between the two.  Others change with an echo, a brake or a fade.
- **Queue and playlists**: choose what's next, or have a list played in a random order that mixes well.
- **Waveforms**: coloured by phrase, with a close-up of the beats around the playhead.  Right-click one to change its
  height, and the lines' colours, opacity and thickness.
- **Mixer**: a DJ mixer's faders, crossfader and high-pass filters move as Continua mixes, and you can move them too.
  There's a slider for the limiter as well: the further up, the more it evens out the loud and quiet parts.
  Double-click one to put it back.
- **Corrections**: in the Analysis window, hear a track's beats as clicks over it, and move its downbeats, phrases and
  mix points if they're wrong.  Where the beats drift from the music, move those from the cursor on, or select a section
  to change its tempo or even out its beats.  The beats can be made to start or end sooner or later too, and a
  mix-in can start before its track does, or a mix-out end after it.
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
serves the page: all the rest is JavaScript, in `wwwroot/js/`.

Each script is one small part of Continua, as an immediately invoked function that returns what the rest may use, such
as `Continua.Playlists`.  A part that's made more than once, or shares its state with others, is a function to call
instead, such as `Continua.LibraryPanelGrid`.  There are no classes.

`Program.cs` joins them into two bundles, in the order of their paths: a folder's own scripts first, and then its
subfolders'.  So nothing has to be added to a list, but a script can only use, as it loads, those before it.  Those that
others need straight away have extra hyphens in their names, to come first, such as `continua----init.js` and
`continua---elements.js`.

| Folder | What's in it |
| --- | --- |
| `continua` | The page: what the rest share, such as storage, messages and elements |
| `continua/analysis` | Decoding and analysing the tracks, in the background, and which beats are downbeats |
| `continua/library` | The music folders, their tracks and tags, playlists, and exporting and importing them all |
| `continua/player` | Playing and mixing, with the Web Audio API |
| `continua/test-cases` | The test cases, and running them |
| `continua/waveforms` | Drawing the waveforms and the lines over them, and the menu to change their styles |
| `continua/now-playing`, `continua/library-panel`, `continua/queue-panel` | The three parts of the page |
| `continua/mixer` | The mixer, popped in to the player |
| `continua/analysis-window`, `continua/test-cases-window` | The two windows |
| `continua-analysis` | Finds the beats, downbeats, phrases and mix points, on a worker |

The page is `Views/Home/Index.cshtml`.

### The analysis

1. The track's spectrum is measured every few milliseconds.
2. The whole-number tempo that best fits the bass's rises is found, then the beats, a few at a time, by fitting a
   start and a beat length to them.
3. The beats are moved onto the kick drum's attacks.  A quiet intro follows the main section's tempo, if that fits.
   If the tempo isn't steady, as when it's played live, all the beats are found again together, by following the
   music while keeping near its overall tempo.  If the beat moves by half a beat part of the way through, as in a
   breakdown, the beats are put where they belong on both sides of it, by its kicks and snares.
4. Downbeats and phrases are placed where the music changes most, with the snares on beats 2 and 4.  Phrases are 4 bars
   (16 beats), unless the track repeats itself after another number throughout (3, 5, 6 or 7 bars).  Either way, the
   analysis looks for clear signs of a shorter or longer one, or of a bar cut to half, and carries on from there.  One
   sign is that parts of the track that sound alike then come at the same place in their phrases.
5. The mix-in and mix-out are chosen from the phrases near the start and end, and the mix-out so that it doesn't end just
   as the music lifts, as it does into a chorus.  A few other places to mix in and out are kept too, with how
   energetic the music is there, to choose from in future; the Analysis window shows them.

The comments at the top of `continua-analysis/continua-analysis.js` describe it in more detail.

### Changing the analysis

Raise `VERSION` in both `continua-analysis/continua-analysis---constants.js` and
`continua/analysis/continua-analyser.js`.  Libraries are then analysed again, except for tracks that have been corrected
by hand.

To check a change, use test cases: tracks whose beats, phrases and mix points have been checked by ear and saved from
the Analysis window.  The Test cases window runs them against the analysis as it is now, and shows what it gets right.
Phrases may be divided up in more than one right way, so those that differ from a test case's only fail it if they
don't come back into step.

## Publishing

`Publish.bat` publishes the site from `C:\Continua` to `C:\inetpub\Continua`, where IIS serves it.  It can be run
while the site is up, as IIS runs it from a shadow copy.  The app pool needs "No Managed Code", and permission to modify
`C:\inetpub\ContinuaShadowCopy`.

The site's other addresses redirect to its main one, as set in `appsettings.Production.json`.
