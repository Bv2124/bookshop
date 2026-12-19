"""Repoint the seeded video books to PUBLIC, still-working sample MP4s.

The original gtv-videos-bucket URLs now return 403 (Google locked that bucket),
so playback would fail. These replacements were confirmed reachable with HTTP
range support.

Run:  python manage.py shell -c "exec(open('fix_video_urls.py').read())"
"""
from store.models import Book

# title -> working MP4 URL (range-enabled, public)
URLS = {
    # Not bunny/movie.mp4: that one is 249 MB with the moov atom at the end of the
    # file, which makes the browser chain several huge range requests and fail on
    # some networks. This 1 MB clip has its moov atom first, so it starts instantly.
    "Big Buck Bunny": "https://test-videos.co.uk/vids/bigbuckbunny/mp4/h264/360/Big_Buck_Bunny_360_10s_1MB.mp4",
    "Elephants Dream": "https://media.w3.org/2010/05/video/movie_300.mp4",
    "Sintel": "https://media.w3.org/2010/05/sintel/trailer.mp4",
    "Tears Of Steel": "https://test-videos.co.uk/vids/jellyfish/mp4/h264/720/Jellyfish_720_10s_1MB.mp4",
    "For Bigger Blazes": "https://www.w3schools.com/html/mov_bbb.mp4",
    "For Bigger Escapes": "https://test-videos.co.uk/vids/bigbuckbunny/mp4/h264/360/Big_Buck_Bunny_360_10s_1MB.mp4",
    "For Bigger Fun": "https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4",
    "For Bigger Joyrides": "https://media.w3.org/2010/05/bunny/trailer.mp4",
    "For Bigger Meltdowns": "https://test-videos.co.uk/vids/sintel/mp4/h264/720/Sintel_720_10s_1MB.mp4",
    "Subaru Outback On Street And Dirt": "https://download.blender.org/peach/bigbuckbunny_movies/BigBuckBunny_320x180.mp4",
    "We Are Going On Bullrun": "https://media.w3.org/2010/05/video/movie_300.mp4",
    "What Car Can You Get For A Grand": "https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4",
}

updated = 0
for title, url in URLS.items():
    n = Book.objects.filter(title=title).update(video_url=url)
    updated += n

print(f"Updated video_url on {updated} books.")
