# <img src='https://raw.githubusercontent.com/emkay-voice/design/main/icons/my-emkay.png' card_color='#000000' width='50' height='50' style='vertical-align:bottom'/> My Emkay – my.emkay.ai

All your Emkays as one: the work PC, the living room, the old tablet in the
bedroom – their skills, their settings, what they remember. A page in your
browser, with no account and no server of ours.

> **Status: first proposal.** Log in with the code (or the link), see your
> devices, install and uninstall skills on each, keep a library of your
> skills, get skills from the Emkay store, change the skills' settings.
> In all Emkay languages.

## How it works

My Emkay is one more member of your group of devices – the group
[ovos-PHAL-plugin-sync](https://github.com/emkay-voice/ovos-PHAL-plugin-sync)
makes. The devices meet in a place you chose (a private GitHub repository,
or WebDAV), each writing only its own sealed file. This page reads theirs
and writes its own, in your browser:

- **Logging in is having the code.** Scan the QR code a device shows
  (control panel → My devices → Show the code) with your phone: Emkay makes
  it a link, `my.emkay.ai/#join=…`, and the code after `#` never leaves your
  browser. It is kept in this browser only; *Log out* forgets it.
- **Synced, not connected.** Nothing here reaches a device. *Install on the
  bedroom one* is an order in this page's file; the bedroom Emkay carries it
  out the next time it syncs (every minute, when it is on), and the page
  says so until then. The same for settings.
- **Your skills** are a library: every skill you install on one of your
  Emkays, and what you add from the store here. A skill is never put on a
  device by itself – an old tablet should not get what the work PC has – you
  choose which device gets which.
- **Settings** come from each skill's own settings form (settingsmeta),
  which the devices describe in their files.
- **Install on…** from [Emkay Blocks](https://blocks.emkay.ai) and
  [Emkay Code](https://github.com/emkay-voice/code): Blocks opens this page
  in a sheet (`my.emkay.ai/#install&embed` – the same site, so already logged
  in) and hands over the skill it made, as a wheel; Code opens it with the
  skill's GitHub address (`#install=git+https://github.com/…&skill=…&title=…`).
  You tick your Emkays and press Install: a wheel is sealed where the devices
  meet (`pkg-<sha256>.sealed`, which no device mistakes for a member's file),
  and each Emkay installs it the next time it syncs. It goes in your skills
  too, so it can go on another Emkay later. The page says where the skill
  came from, and nothing is installed without the button.

The format is the plugin's, and CI checks both ways that they agree: files
sealed by the plugin open and merge the same here, and a file sealed here
opens in Python.

## Files

```
site/              the page, published as it is (GitHub Pages, my.emkay.ai)
  js/crypto.js     sealing, as ovos_phal_plugin_sync/crypto.py (WebCrypto)
  js/journal.js    a member's file and merging, as journal.py
  js/storage.js    GitHub and WebDAV from a browser
  js/group.js      this browser as a member: the code, its own file
  js/app.js        the page
  texts.json       its words (tools/texts.py writes it)
tools/texts.py     the words in every Emkay language, to review and correct
tools/vectors.py   files made by the plugin, for the format test
tests/             node --test tests/format.test.mjs
```

## Try it

```
python3 -m http.server -d site 8799
```

and open `http://127.0.0.1:8799/` with the link or code from one of your
devices.

## Questions and ideas

Ask, share an idea or show what you made in [Emkay Help](https://github.com/orgs/emkay-voice/discussions/categories/emkay-help) in Emkay's discussions – reading needs no account. Something that doesn't work goes in this repo's [issues](https://github.com/emkay-voice/my/issues).

## License

Apache-2.0. Made by [emkay-voice](https://github.com/emkay-voice), maintained
by Andreas Lorensen. QR codes are drawn with
[qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) by
Kazuhiko Arase (MIT), in `site/vendor/qrcode`.
