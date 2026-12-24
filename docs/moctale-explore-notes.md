# Moctale Explore design notes

Based on the supplied desktop screenshot. The measurements are approximate screenshot pixels. Hover, scrolling, search, and mobile behavior could not be verified from this view.

| Element | Visible detail | Takeaway for MovieList |
| --- | --- | --- |
| Poster grid | The main column fits five posters across. Each cover is about 128 × 192 px, with about 24 px between covers. | Use the 2:3 cover ratio and generous gaps as a desktop density reference. |
| Card text | A title and a smaller metadata line sit directly under each poster. Labels distinguish a new movie, a trailer, or a season trailer. Longer titles appear cut off. | Keep metadata short and reserve two lines for long titles so similar films are easier to distinguish. |
| Page columns | A roughly 340 px sidebar sits beside the discovery grid. It contains an ad slot, two featured links, and a weekly interest ranking. | A compact sidebar could show a personal viewing queue or recent activity when the screen is wide enough. Keep the daily pick on Watchlist. |
| Navigation | The logo aligns with the first poster column. Explore has a visible label and a purple underline, while neighboring destinations use icons. | Align the logo and grid to one edge. Keep MovieList’s text labels and give the selected tab a clear marker. |
| Section hierarchy | Each collection starts with a small icon and a heading. A purple background behind the first collection fades into black farther down. | Use one restrained accent near the start of Explore. Let section headings and spacing separate the remaining collections. |

The most useful detail is the balance between cover size and spacing. Several titles remain visible at once, and each has a clear place for its name and release information.
