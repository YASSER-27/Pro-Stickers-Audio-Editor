from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
import shutil
import subprocess
import sys


def convert_pair(
    ffmpeg: str,
    sticker: Path,
    audio: Path,
    output_dir: Path,
    timeout: int = 60,
) -> tuple[str, bool, str]:
    out_path = output_dir / f"{sticker.stem}.mp4"

    cmd = [
        ffmpeg,
        "-y",
        "-loglevel",
        "error",
        "-nostdin",
        "-stream_loop",
        "-1",
        "-i",
        str(sticker),
        "-i",
        str(audio),
        "-vf",
        "scale=trunc(iw/2)*2:trunc(ih/2)*2",
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "23",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-b:a",
        "128k",
        "-shortest",
        str(out_path),
    ]

    try:
        subprocess.run(
            cmd,
            check=True,
            capture_output=True,
            text=True,
            stdin=subprocess.DEVNULL,
            timeout=timeout,
        )
        return sticker.stem, True, str(out_path)
    except subprocess.TimeoutExpired:
        return sticker.stem, False, f"Timed out after {timeout}s"
    except subprocess.CalledProcessError as exc:
        err = (exc.stderr or "").strip()
        return sticker.stem, False, err or f"FFmpeg exited with code {exc.returncode}"


def convert_all(
    ffmpeg: str,
    pairs: list[tuple[Path, Path]],
    output_dir: Path,
    max_workers: int = 4,
) -> None:
    output_dir.mkdir(parents=True, exist_ok=True)
    total = len(pairs)
    completed = 0

    with ThreadPoolExecutor(max_workers=max_workers) as executor:
        futures = [
            executor.submit(convert_pair, ffmpeg, sticker, audio, output_dir)
            for sticker, audio in pairs
        ]
        for future in as_completed(futures):
            name, ok, info = future.result()
            completed += 1
            if ok:
                print(f"[{completed}/{total}] Done: {info}", flush=True)
            else:
                print(f"[{completed}/{total}] Failed '{name}': {info}", flush=True)


def find_pairs(stickers_dir: Path, audio_dir: Path) -> list[tuple[Path, Path]]:
    stickers = {
        p.stem: p
        for p in stickers_dir.iterdir()
        if p.is_file() and p.suffix.lower() == ".webp"
    }
    audios = {
        p.stem: p
        for p in audio_dir.iterdir()
        if p.is_file() and p.suffix.lower() == ".ogg"
    }
    matched_names = sorted(stickers.keys() & audios.keys())
    return [(stickers[name], audios[name]) for name in matched_names]


def main() -> int:
    base_dir = Path(__file__).resolve().parent
    stickers_dir = base_dir / "stickers"
    audio_dir = base_dir / "audio"
    output_dir = base_dir / "output"

    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        print("Error: ffmpeg was not found in PATH.", flush=True)
        return 1

    if not stickers_dir.exists() or not audio_dir.exists():
        print(
            f"Error: Make sure '{stickers_dir}' and '{audio_dir}' both exist.",
            flush=True,
        )
        return 1

    pairs = find_pairs(stickers_dir, audio_dir)
    print(f"Stickers : {stickers_dir}", flush=True)
    print(f"Audio    : {audio_dir}", flush=True)
    print(f"Output   : {output_dir}", flush=True)
    print(f"Pairs    : {len(pairs)}", flush=True)

    if not pairs:
        print("No matching .webp and .ogg filenames found.", flush=True)
        return 0

    convert_all(ffmpeg, pairs, output_dir)
    return 0


if __name__ == "__main__":
    sys.exit(main())