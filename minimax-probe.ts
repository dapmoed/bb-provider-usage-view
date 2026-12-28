export const quotaProbe = String.raw`
import fcntl, json, os, pty, re, select, signal, struct, sys, tempfile, termios, time

with tempfile.TemporaryDirectory(prefix="bb-mcode-usage-") as directory:
    observer = os.path.join(directory, "credits.cjs")
    with open(observer, "w") as script:
        script.write(sys.argv[2])
    pid, fd = pty.fork()
    if pid == 0:
        os.chdir(directory)
        os.environ["TERM"] = "xterm-256color"
        os.environ["NODE_OPTIONS"] = os.environ.get("NODE_OPTIONS", "") + ' --require="' + observer + '"'
        os.execv(sys.argv[1], [sys.argv[1]])
    output = b""
    sent = False
    ready_at = None
    result = {"status": "error"}
    try:
        fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", 50, 140, 0, 0))
        os.set_blocking(fd, False)
        deadline = time.monotonic() + 24
        while time.monotonic() < deadline:
            if not sent and ready_at is not None and time.monotonic() >= ready_at:
                os.write(fd, b"/status\r")
                sent = True
                output = b""
            if not select.select([fd], [], [], 0.2)[0]:
                continue
            try:
                chunk = os.read(fd, 65536)
            except BlockingIOError:
                continue
            except OSError:
                break
            if not chunk:
                break
            output = (output + chunk)[-262144:]
            if (b"state=blocked:reason=login" in output or
                    b"blocked:app=mcode:reason=login" in output or
                    b"state=blocked:kind=auth:app=mcode" in output):
                result = {"status": "unauthenticated"}
                break
            if not sent:
                if ready_at is None and b"state=idle:app=mcode" in output:
                    ready_at = time.monotonic() + 1
                continue
            clean = re.sub(rb"\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)", b"", output)
            clean = re.sub(rb"\x1b\[[0-?]*[ -/]*[@-~]", b"", clean)
            if b"MCode status" not in clean:
                continue
            if b"Run /login to view plan and quota" in clean or b"Sign in with /login" in clean:
                result = {"status": "unauthenticated"}
                break
            rows = {}
            for line in clean.decode(errors="replace").splitlines():
                match = re.search(r"\b(5-hour|Weekly)\b[^│\r\n]*?\b(\d{1,3})% left(?: · resets in ([^│\r\n]+))?", line)
                if match and int(match[2]) <= 100:
                    rows[match[1]] = [int(match[2]), (match[3] or "").strip()]
            if rows:
                result = {"status": "ok", "rows": rows}
            if len(rows) == 2 or b"No Token Plan subscription" in clean or b"Temporarily unavailable" in clean:
                break
    finally:
        try:
            os.kill(pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
        os.close(fd)
    try:
        with open(os.path.join(directory, "balance")) as balance:
            result["remainingCredits"] = float(balance.read(32))
    except (OSError, ValueError):
        pass
    print(json.dumps(result))
`;
