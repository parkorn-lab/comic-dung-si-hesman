#!/usr/bin/env python3
"""
Làm nét (Real-ESRGAN) và tối ưu dung lượng (WebP) cho các tập Dũng Sĩ Hesman.
Mặc định xử lý từ tập 005 đến 160, tự bỏ qua ảnh đã có bản .webp (resume-safe).

Ví dụ chạy:
  python packages/content-db/.local/imports/dung-si-hesman/enhance_hesman.py --from 5 --to 10
  python packages/content-db/.local/imports/dung-si-hesman/enhance_hesman.py --from 5 --to 160 --quality 88
  python packages/content-db/.local/imports/dung-si-hesman/enhance_hesman.py --from 5 --to 160 --no-ai --quality 85
"""

import argparse
import os
import subprocess
import tempfile
import time
from pathlib import Path
from PIL import Image

DEFAULT_ROOT = Path(__file__).resolve().parent
DEFAULT_REALESRGAN = os.environ.get(
    'REALESRGAN_COMMAND',
    r'C:\Users\Admin\tools\realesrgan-ncnn-vulkan-20220424\realesrgan-ncnn-vulkan.exe',
)


def process_image(
    src_path: Path,
    dst_path: Path,
    *,
    use_ai: bool,
    realesrgan_cmd: str,
    model: str,
    scale: int,
    target_width: int,
    quality: int,
    replace_source: bool,
) -> tuple[int, int]:
    orig_bytes = src_path.stat().st_size
    with Image.open(src_path) as im:
        orig_w, orig_h = im.size

    if use_ai and orig_w < target_width:
        with tempfile.TemporaryDirectory(prefix='hesman-ai-') as tmp:
            raw_out = Path(tmp) / 'out.png'
            subprocess.run(
                [
                    realesrgan_cmd,
                    '-i', str(src_path),
                    '-o', str(raw_out),
                    '-n', model,
                    '-s', str(scale),
                    '-f', 'png',
                ],
                check=True,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.PIPE,
            )
            with Image.open(raw_out) as up:
                new_w = min(up.width, target_width)
                new_h = round(orig_h * new_w / orig_w)
                if up.width != new_w:
                    up = up.resize((new_w, new_h), Image.Resampling.LANCZOS)
                up.save(dst_path, format='WEBP', quality=quality, method=6)
    else:
        with Image.open(src_path) as im:
            if im.mode not in ('RGB', 'RGBA'):
                im = im.convert('RGB')
            im.save(dst_path, format='WEBP', quality=quality, method=6)

    new_bytes = dst_path.stat().st_size
    if replace_source and dst_path != src_path:
        src_path.unlink()
    return orig_bytes, new_bytes


def main() -> None:
    parser = argparse.ArgumentParser(description='Enhance & compress Hesman chapter images.')
    parser.add_argument('--root', type=Path, default=DEFAULT_ROOT, help='Thư mục chứa tap-005..tap-160')
    parser.add_argument('--from', dest='tap_from', type=int, default=5, help='Tập bắt đầu (mặc định: 5)')
    parser.add_argument('--to', dest='tap_to', type=int, default=160, help='Tập kết thúc (mặc định: 160)')
    parser.add_argument('--realesrgan', default=DEFAULT_REALESRGAN, help='Đường dẫn realesrgan-ncnn-vulkan.exe')
    parser.add_argument('--model', default='realesr-animevideov3', help='Model Real-ESRGAN')
    parser.add_argument('--scale', type=int, default=2, choices=[2, 3, 4], help='Hệ số upscale')
    parser.add_argument('--target-width', type=int, default=1200, help='Chiều rộng mục tiêu (px)')
    parser.add_argument('--quality', type=int, default=90, help='Chất lượng WebP (80-100)')
    parser.add_argument('--no-ai', action='store_true', help='Bỏ qua Real-ESRGAN, chỉ nén WebP bằng Pillow')
    parser.add_argument('--replace', action='store_true', help='Xóa file .jpg/.png gốc sau khi tạo .webp')
    parser.add_argument('--dry-run', action='store_true', help='Chỉ đếm số ảnh cần xử lý')
    args = parser.parse_args()

    use_ai = not args.no_ai
    if use_ai and not args.dry_run and not Path(args.realesrgan).is_file():
        raise SystemExit(f'Không thấy công cụ AI: {args.realesrgan} (hoặc chạy với --no-ai)')

    total_in = 0
    total_out = 0
    total_done = 0
    total_skipped = 0
    t_start = time.time()

    for num in range(args.tap_from, args.tap_to + 1):
        ch_dir = args.root / f'tap-{num:03d}'
        if not ch_dir.is_dir():
            continue
        sources = sorted(
            p for p in ch_dir.iterdir()
            if p.is_file() and p.suffix.lower() in ('.jpg', '.jpeg', '.png')
        )
        pending = [p for p in sources if not p.with_suffix('.webp').exists()]
        total_skipped += len(sources) - len(pending)

        if args.dry_run:
            total_done += len(pending)
            continue

        if not pending:
            continue

        ch_t0 = time.time()
        ch_in = 0
        ch_out = 0
        for idx, src in enumerate(pending, 1):
            dst = src.with_suffix('.webp')
            in_b, out_b = process_image(
                src,
                dst,
                use_ai=use_ai,
                realesrgan_cmd=args.realesrgan,
                model=args.model,
                scale=args.scale,
                target_width=args.target_width,
                quality=args.quality,
                replace_source=args.replace,
            )
            ch_in += in_b
            ch_out += out_b
            total_done += 1
            if idx % 10 == 0 or idx == len(pending):
                elapsed = time.time() - ch_t0
                print(
                    f'tap-{num:03d}: {idx}/{len(pending)} '
                    f'({ch_in / (1024*1024):.1f} -> {ch_out / (1024*1024):.1f} MB, {elapsed:.1f}s)',
                    flush=True,
                )
        total_in += ch_in
        total_out += ch_out

    elapsed_all = time.time() - t_start
    if args.dry_run:
        print(f'DRY-RUN: {total_done} ảnh cần xử lý, {total_skipped} ảnh đã có .webp')
    else:
        print(
            f'DONE: {total_done} ảnh đã xử lý (bỏ qua {total_skipped}), '
            f'{total_in / (1024*1024):.1f} MB -> {total_out / (1024*1024):.1f} MB, '
            f'thời gian {elapsed_all:.1f}s'
        )


if __name__ == '__main__':
    main()

