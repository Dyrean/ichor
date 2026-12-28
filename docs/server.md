# Ichor on a server

Pi then works on the server, also while your own computer is off, and you use it from any of your devices.

Whoever signs in can run commands on that server. That is why Ichor never listens on the internet by
itself. Put it on a private Tailscale network, as below, and give it a user of its own that has
nothing it shouldn't touch.

## Install

You need a 64-bit Intel or AMD Linux server with Node.js 22.19 or newer and git.

On your computer, in Ichor's folder:

```sh
./tools/pack-server.sh
scp target/ichor-server.tar.gz you@server:
```

On the server, as the user Pi should work as (not root):

```sh
tar -xzf ichor-server.tar.gz
./ichor/setup.sh
```

Then sign Pi in to a model on the server. Its logins live in `~/.pi/agent`, and each machine needs
its own:

```sh
cd ichor && ./engine/node_modules/.bin/pi     # then type /login
```

## Reach it

[Tailscale](https://tailscale.com) connects your own devices and nobody else's. With it on the server
and on your devices, run this on the server:

```sh
tailscale serve --bg 7777
```

It prints an address such as `https://server.your-net.ts.net`. Don't use `tailscale funnel`: that
opens Ichor to the whole internet.

Without Tailscale, `ssh -L 7777:127.0.0.1:7777 you@server` brings it to `http://127.0.0.1:7777` for as
long as that command runs.

## Sign in devices

Open the address in a browser, or enter it in Ichor's app. The device shows a code, and the first time you approve it on the server:

```sh
cd ichor && ./ichor approve ABCD-2345
```

After that, any signed-in device can do it: *Settings → Devices*, then *+ Add device*. The same place lists your
devices and removes them; a removed device is signed out at once. Codes and links work once, for
10 minutes.

Lost every device? `./ichor approve` always works, for whoever can log in to the server.

## Look after it

- **Update:** pack and copy again, then repeat the two commands under *Install*. Sessions stay.
- **Back up:** stop it, then copy `ichor.db` and the `.bloodroam` folder.
- **See what it says:** `journalctl --user -u ichor`.
- **Stop or start:** `systemctl --user stop ichor`, or `start`.
