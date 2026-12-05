# CTF Name

The CTF (Capture the Flag) Template (TODO: Name) contest takes place on (TODO: date).

Challenges are split in categories and each category contains several challenges. Each category is a folder and each challenge is a folder in its category folder. Categories are listed in the `config` file:
```
categories="crypto exploit misc reverse web sample"
```
The `config` file also defines the timestamp to use for challenge archives. You need this to keep archive files identical if created using the same contents but at different timestamps; it means identical checksums that can then be verified by participants.

## Creating a Challenge

A challenge is created as a subfolder in its category folder. A sample challenge folder is `sample/piece_of_pie/` with the contents below:
```
sample/piece_of_pie/
|-- README.md
|-- public/
|   `-- piece_of_pie*
|-- flag
|-- sol/
|   `-- exploit.py
`-- src/
    |-- .gitignore
    |-- Makefile
    `-- piece_of_pie.c
```
As above, the challenge folder must have:
* a `README.md` similar to the one in the `sample/piece_of_pie` folder that provides:
  * the challenge title
  * the challenge description, also showing hints and score
  * a description of the vulnerability
  * a description of the exploit/solution
  * instructions on deploying it and its required environment
* a `flag` file containing the flag to be captured;
* a `src/` subfolder used for building the challenge. It must provide a `Makefile` file with a `clean` and `public` target (possibly a `private` target). If building source code files, provide a `.gitignore` file that ignores output files (such as executables). The relevant output files are to be placed in the `public/` subfolder.
* a `sol/` subfolder containing the solution/exploit script. It is recommended to name it `exploit.py` or similar.
* a `public/` subfolder where build results from the `src/` subfolder and additional required files are to be placed. The contents of this folder are to be packed into the challenge archive that will be be published to the participants.
* an optional `private/` subfolder folder where private build results from the `src/` subfolder are to be placed. The contents of this folder are to be packed into the challenge archive that will be be deployed privately in the CTF infrastructure.

## Packing a Challenge

Use Bash, GNU tar, GNU coreutils, and Make for the template scripts. Pass one or more
challenge paths, or omit them to process all configured categories. Explicit relative
paths resolve from the calling directory first and then from the repository. The
configuration is loaded from the repository.

```bash
./make-src sample/piece_of_pie
./public-src sample/piece_of_pie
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

## Deploying a Challenge

Deploy private challenge files to the contest infrastructure and distribute the
public archives separately. Provide the required environment and deployment steps in
each challenge README. The `util/` directory contains the original template's setup
helpers. The sample expects the flag at `/home/ctf/flag`.
