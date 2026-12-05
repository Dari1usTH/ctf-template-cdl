# CTF Name

The CTF (Capture the Flag) Template helps authors build, check, package, and deploy
challenge files for a contest.

Challenges are grouped into category directories listed in `config`. Edit the
categories, the archive timestamp, and the expected flag prefix for your event.

```bash
categories="crypto exploit misc reverse web sample"
tar_mtime="2016-09-01"
flag_prefix="OWASPCTF"
```

## Creating a Challenge

Create a directory under its category, following the layout in
[`sample/piece_of_pie/`](sample/piece_of_pie/).

```text
sample/piece_of_pie/
├── README.md
├── flag
├── public/
├── sol/
└── src/
    └── Makefile
```

- `README.md` describes the challenge, hints, score, vulnerability, solution, and
  deployment environment.
- `flag` contains a unique, nonempty flag, such as `OWASPCTF{example}`.
- `src/` contains the build files. Its Makefile needs `clean` and `public`
  targets and may include a `private` target.
- `sol/` contains the author's solution.
- `public/` contains the files distributed to participants.
- An optional `private/` contains files for the contest infrastructure.

### Checking a Challenge

Run the checker with Node.js 22 or later. Specify challenge paths or category names.
With no arguments it checks all configured challenges. GitHub Actions checks
`sample/` on pushes and pull requests.

```bash
./check-challenge sample
./check-challenge sample/piece_of_pie
```

The checker validates the layout, Makefile targets, README sections, flag format, and
duplicate flags. It reports exact flag bytes in public files, sensitive paths such as
`sol/`, `.git/`, and `.env`, and exact copies of nonempty files from the same
challenge's `private/` directory. Missing README sections are warnings. Errors
produce a nonzero exit status.

The scanner checks raw bytes. Review encoded flags, nested archives, and partial
copies of private files separately before publishing. Challenge names ending in
`_private` also produce a warning because their public archives resemble private
archives.

## Packing a Challenge

Use Bash, GNU tar, GNU coreutils, and Make for the template scripts. Pass one or more
challenge paths, or omit them to process all configured categories. Explicit relative
paths resolve from the calling directory first and then from the repository. The
configuration is loaded from the repository.

```bash
./make-src sample/piece_of_pie
./public-src sample/piece_of_pie
./check-challenge sample/piece_of_pie
./pack-public sample/piece_of_pie
```

`make-src` runs the default build target. `clean-src`, `public-src`, and
`private-src` run the corresponding Makefile targets. Both packers write to the
calling directory. `pack-public` writes `<challenge>_<md5>.tar` for participants,
and `pack-private` writes `<challenge>_private_<md5>.tar` for contest infrastructure.

Both packers use the same fixed timestamp, sorted entries, numeric owner and group
`0:0`, and normalized permissions. Given the same entries, file content, and
executable bits, they generate the same archive with GNU tar. These changes affect
the tar headers and may reorder entries compared with the original packers. Keep
the published checksum for an existing download and publish a new checksum for
any regenerated archive. MD5 here identifies archive content and is also part of
the filename.

## Author Web Interface

Start Docker Engine or Docker Desktop with the Compose plugin. `./install.sh` checks
that both are available and builds the application image. It does not install
packages or change the system; if Docker is missing, see
<https://docs.docker.com/engine/install/>.

```bash
./run.sh
./stop.sh
```

Open `http://127.0.0.1:8080` and sign in with the token printed by `run.sh`.
Re-running the script asks before recreating an existing instance. The workspace,
token, archives, and logs persist across restarts.

The published port binds to `127.0.0.1` by default. You can set `CTF_PORT` to
change the port or `CTF_BIND` to a literal LAN IP address for LAN access. With
`CTF_BIND=0.0.0.0`, `run.sh` prints and allows local IPv4 addresses. On Linux
with `ip` available, it skips `docker*` and `br-*` interfaces. The fallback
uses `hostname -I`, which may include bridge addresses. When starting Compose
directly with a wildcard bind, set `CTF_ALLOWED_HOSTS` to a comma- or
space-separated list of IP addresses. Use `CTF_TIMEZONE` to change batch dates
from UTC and `CTF_WORKSPACE` to select a different checkout.

- **Challenges:** Select a challenge and adjust its public and private file lists.
  The challenge list reports validation and public-file issues. Review the
  selected files and planned archive contents before creating it.
  An empty private selection generates no private archive.
- **Import:** Upload a folder or a ZIP or TAR archive. Choose a category, review its
  files and any layout or public-file issues before confirming the import.
  Existing challenges are protected from overwrites.
- **Archives:** Review batches in `Challenges/`, including manifests and checksums.
  Use **Check** to recalculate MD5 and SHA-256, or inspect the archive and compare it with
  the previous batch.
- **History & undo:** Restore deleted challenge folders, archives, and batches, or
  undo a batch creation or import. The local log is in `.ctf-author/events.jsonl`.
  See [Emptying the trash](app/ARCHITECTURE.md#emptying-the-trash) for cleanup.

For the API, manifest, and storage layout, see [Architecture](app/ARCHITECTURE.md).

## Deploying a Challenge

Deploy private challenge files to the contest infrastructure and distribute the
public archives separately. Provide the required environment and deployment steps in
each challenge README. The `util/` directory contains the original template's setup
helpers. The sample expects the flag at `/home/ctf/flag`.
