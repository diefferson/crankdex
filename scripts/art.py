"""Render the small terminal and pixel wordmark for the Playdate launcher."""
from pathlib import Path
import struct
import zlib

out = Path("playdate/Source/system")
out.mkdir(exist_ok=True)
glyphs = {
    "C": (15, 16, 16, 16, 16, 16, 15),
    "R": (30, 17, 17, 30, 20, 18, 17),
    "A": (14, 17, 17, 31, 17, 17, 17),
    "N": (17, 25, 25, 21, 19, 19, 17),
    "K": (17, 18, 20, 24, 20, 18, 17),
    "D": (30, 17, 17, 17, 17, 17, 30),
    "E": (31, 16, 16, 30, 16, 16, 31),
    "X": (17, 17, 10, 4, 10, 17, 17),
}


def chunk(name, data):
    return (struct.pack(">I", len(data)) + name + data +
            struct.pack(">I", zlib.crc32(name + data)))


def render(name, width, height, scale):
    pixels = [bytearray([255]) * width for _ in range(height)]

    def rect(x, y, w, h, color=0):
        for line in pixels[y:y+h]:
            line[x:x+w] = bytes([color]) * w

    x0, y0 = (width-16*scale)//2, (height-15*scale)//2
    if name != "icon":
        y0 -= 23
        for y in range(4, height-4, 6):
            for x in range(4, width-4, 6):
                if abs(x-width//2) > 123 or abs(y-height//2) > 88:
                    rect(x,y,2,2)
        for i, letter in enumerate("CRANKDEX"):
            for y, mask in enumerate(glyphs[letter]):
                for x in range(5):
                    if mask & (16 >> x):
                        rect(width//2-94+(6*i+x)*4, y0+16*scale+4*y, 4, 4)

    def cell(x, y, w, h, color=0):
        rect(x0+x*scale, y0+y*scale, w*scale, h*scale, color)
    cell(1,0,14,11)
    cell(0,1,16,9)
    cell(2,2,12,7,255)
    cell(4,4,2,2)
    cell(10,4,2,2)
    cell(7,7,2,1)
    cell(6,11,4,1)
    cell(3,12,10,1)
    for x in range(1,16,2):
        cell(x,14,1,1)
    hdr = struct.pack(">IIBBBBB", width, height, 8, 0, 0, 0, 0)
    data = zlib.compress(b"".join(b"\0"+line for line in pixels))
    (out / (name+".png")).write_bytes(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR",hdr) +
                                     chunk(b"IDAT",data) + chunk(b"IEND",b""))


render("icon",32,32,2)
render("card",350,155,6)
render("launchImage",400,240,8)
