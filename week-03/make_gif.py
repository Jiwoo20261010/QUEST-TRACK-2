"""펫이 타자를 치다가 조는 움직이는 그림(pet.gif)을 만든다.

실행: week-03 폴더에서  .venv\\Scripts\\python make_gif.py
결과: pet.gif
"""
from pathlib import Path

from PIL import Image

HERE = Path(__file__).parent
FRAMES = HERE / "art" / "frames"
OUT = HERE / "pet.gif"
HEIGHT = 300               # GIF 높이(px)
BACKGROUND = (255, 255, 255)  # GIF 는 반투명을 못 해서 흰 배경에 올린다

# (그림 이름, 보여 줄 시간 ms) 순서대로
SCRIPT = (
    [("idle", 600)]
    + [("type_a", 130), ("type_b", 130)] * 8   # 타닥타닥 치기
    + [("idle", 900)]                          # 잠깐 쉬고
    + [("sleep", 2200)]                        # 꾸벅 졸기
)


def load(name):
    img = Image.open(FRAMES / f"{name}.png").convert("RGBA")
    width = round(img.width * HEIGHT / img.height)
    img = img.resize((width, HEIGHT), Image.LANCZOS)
    canvas = Image.new("RGBA", img.size, BACKGROUND + (255,))
    canvas.alpha_composite(img)
    return canvas.convert("RGB")


def main():
    cache = {name: load(name) for name, _ in SCRIPT}
    images = [cache[name] for name, _ in SCRIPT]
    durations = [ms for _, ms in SCRIPT]
    images[0].save(
        OUT, save_all=True, append_images=images[1:],
        duration=durations, loop=0, optimize=True,
    )
    print(f"saved: pet.gif ({len(images)} frames, {sum(durations) / 1000:.1f}s loop)")


if __name__ == "__main__":
    main()
