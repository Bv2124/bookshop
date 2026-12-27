# Real cover images

The published covers of the real works in the showcase catalogue (`seed_showcase.py`), and
fitting public-domain art for the invented demo titles (see the last section).
`store.covers.real_cover()` maps a book title to one of these files; every other book
keeps its generated cover. Files were resized to at most 900 px wide and saved as WebP.

| File | Book(s) | Source | Licence |
| --- | --- | --- | --- |
| alice.webp | Alice's Adventures in Wonderland | [Wikimedia Commons: Alice's Adventures in Wonderland cover (1865).jpg](https://commons.wikimedia.org/wiki/File:Alice%27s_Adventures_in_Wonderland_cover_(1865).jpg) | Public domain |
| pride.webp | Pride and Prejudice | [Wikimedia Commons: PrideAndPrejudiceTitlePage.jpg](https://commons.wikimedia.org/wiki/File:PrideAndPrejudiceTitlePage.jpg) (1813 title page) | Public domain |
| frank.webp | Frankenstein | [Wikimedia Commons: Frankenstein 1818 edition title page.jpg](https://commons.wikimedia.org/wiki/File:Frankenstein_1818_edition_title_page.jpg) | Public domain |
| dracula.webp | Dracula | [Wikimedia Commons: Dracula1st.jpeg](https://commons.wikimedia.org/wiki/File:Dracula1st.jpeg) (1897 first edition) | Public domain |
| gatsby.webp | The Great Gatsby | [Wikimedia Commons: The Great Gatsby Cover 1925 Retouched.jpg](https://commons.wikimedia.org/wiki/File:The_Great_Gatsby_Cover_1925_Retouched.jpg) (Francis Cugat) | Public domain |
| sintel.webp | Sintel (Trailer) | [Wikimedia Commons: Sintel poster.jpg](https://commons.wikimedia.org/wiki/File:Sintel_poster.jpg) | CC BY 3.0, (c) Blender Foundation, durian.blender.org |
| bunny.webp | Big Buck Bunny (Full Film) | [Wikimedia Commons: Big buck bunny poster big.jpg](https://commons.wikimedia.org/wiki/File:Big_buck_bunny_poster_big.jpg) | CC BY 3.0, (c) Blender Foundation, peach.blender.org |
| bunny-poster2.webp | Big Buck Bunny (YouTube Edition) | [Wikimedia Commons: Peach Bunny Poster.jpg](https://commons.wikimedia.org/wiki/File:Peach_Bunny_Poster.jpg) | CC BY 3.0, (c) Blender Foundation, peach.blender.org |
| bunny-rodents.webp | Big Buck Bunny: Ten-Second Teaser | [Wikimedia Commons: Peach poster rodents.jpg](https://commons.wikimedia.org/wiki/File:Peach_poster_rodents.jpg) (whole poster set on a 3:4 canvas, its top and bottom edges extended) | CC BY 2.5, (c) Blender Foundation, peach.blender.org |
| thinkpython.webp | Think Python | [greenteapress.com/wp/think-python-2e](https://greenteapress.com/wp/think-python-2e/) | Publisher cover (O'Reilly), shown to identify the book |
| thinkjava.webp | Think Java | [greenteapress.com/wp/think-java-2e](https://greenteapress.com/wp/think-java-2e/) | Publisher cover (O'Reilly), shown to identify the book |
| thinkstats.webp | Think Stats | [greenteapress.com/wp/think-stats-2e](https://greenteapress.com/wp/think-stats-2e/) | Publisher cover (O'Reilly), shown to identify the book |
| eloquent.webp | Eloquent JavaScript | [eloquentjavascript.net](https://eloquentjavascript.net/) (4th edition) | Publisher cover (No Starch Press), shown to identify the book |

## Collection images

`collection-gothic.webp` (3:4 cover) and `collection-gothic-banner.webp` (21:9 home-page
banner) for **Gothic and Wonder Classics** (`covers.real_collection_bytes()`) are
composites of three public-domain illustrations, framed over a blurred, darkened copy
of themselves:

| Picture | Source | Licence |
| --- | --- | --- |
| John Tenniel's coloured White Rabbit, *The Nursery Alice* (1890) | [Wikimedia Commons: The White Rabbit (Tenniel) - The Nursery Alice (1890) - BL.jpg](https://commons.wikimedia.org/wiki/File:The_White_Rabbit_(Tenniel)_-_The_Nursery_Alice_(1890)_-_BL.jpg) | CC0 (British Library) |
| Theodor von Holst's frontispiece, *Frankenstein* (1831) | [Wikimedia Commons: Frankenstein.1831.inside-cover.jpg](https://commons.wikimedia.org/wiki/File:Frankenstein.1831.inside-cover.jpg) | Public domain |
| *Dracula*, Archibald Constable & Co abridged edition cover (1901) | [Wikimedia Commons: Dracula Archibald Constable and Company 1901.jpg](https://commons.wikimedia.org/wiki/File:Dracula_Archibald_Constable_and_Company_1901.jpg) | Public domain |

The CC BY posters need visible credit wherever they are shown; the book descriptions
already say "CC BY" and name the Blender Foundation as author.

### The other collections

These hold invented demo titles, so each gets one famous public-domain painting that fits
its theme: the whole painting framed on the right of the banner (the left stays dark for
the title), over a blurred, darkened copy of itself. Portrait paintings fill the 3:4 cover.

| Files | Collection | Painting | Source | Licence |
| --- | --- | --- | --- | --- |
| collection-education*.webp | Education | Raphael, *The School of Athens* (1509–11) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:%22The_School_of_Athens%22_by_Raffaello_Sanzio_da_Urbino.jpg) | Public domain |
| collection-growth*.webp | Personal Growth | Caspar David Friedrich, *Wanderer above the Sea of Fog* (1818) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Caspar_David_Friedrich_-_Wanderer_above_the_sea_of_fog.jpg) | Public domain |
| collection-thriller*.webp | Thriller | J. M. W. Turner, *Rain, Steam and Speed* (1844) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Turner_-_Rain,_Steam_and_Speed_-_National_Gallery_file.jpg) | Public domain |
| collection-children*.webp | Children's Corner | Mary Cassatt, *Little Girl in a Blue Armchair* (1878) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Cassat_-_Blue_Armchair_NGA.jpg) | Public domain |
| collection-starter*.webp | Free Starter Shelf | Jean-Honoré Fragonard, *Young Girl Reading* (c. 1769) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Fragonard,_The_Reader.jpg) | Public domain |

## Covers for the invented demo titles

The books in `seed_learning_demo.py` are invented, so each `book-*.webp` cover is a
public-domain painting or illustration that fits the book, cropped to 3:4 with the
title and author set over a dark scrim at the foot (paintings), or framed on a cream
page above the title (scans with a white ground: the python, the neuron, the cable
map and the penguins). Same serif faces as the generated covers.

| File | Book | Picture | Source | Licence |
| --- | --- | --- | --- | --- |
| book-python.webp | Python in an Afternoon | Albertus Seba, African rock python (*Python sebae*), *Thesaurus* (1734–65) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Albertus_Seba_Python_sebae.jpg) | Public domain |
| book-internet.webp | How the Internet Works | Eastern Telegraph Company, *System and its General Connections* cable map (1901) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:1901_Eastern_Telegraph_cables.png) | Public domain |
| book-money.webp | Money Basics | Quentin Matsys, *The Moneylender and his Wife* (1514) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Massysm_Quentin_%E2%80%94_The_Moneylender_and_his_Wife_%E2%80%94_1514.jpg) | Public domain |
| book-brain.webp | Brains and Learning | Santiago Ramón y Cajal, Purkinje neuron from the human cerebellum (drawing) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Cajal_-_a_purkinje_neuron_from_the_human_cerebellum.jpg) | Public domain |
| book-train.webp | The Last Train to Halden | Claude Monet, *The Saint-Lazare Station* (1877) (raised so the engine clears the title; the strip below is mirrored) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Claude_Monet_-_The_Saint-Lazare_Station_-_Google_Art_Project.jpg) | Public domain |
| book-silent.webp | Silent Frequency | Caspar David Friedrich, *The Monk by the Sea* (1808–10) (raised the same way) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Friedrich,_Caspar_David_-_M%C3%B6nch_am_Meer_-_Alte_Nationalgalerie_in_Berlin.jpg) | Public domain |
| book-lighthouse.webp | The Lighthouse Ledger | J. M. W. Turner, *Bell Rock Lighthouse* (1819) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Joseph_Mallord_William_Turner_-_Bell_Rock_Lighthouse_-_Google_Art_Project.jpg) | Public domain |
| book-penguin.webp | Pip the Penguin Learns to Share | "The penguins gazed at him from the rocky ledges", book illustration (FMIB 34967) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:FMIB_34967_Penguins--The_penguins_gazed_at_him_from_the_rocky_ledges.jpeg) | Public domain |
| book-cloud.webp | The Little Cloud's Big Journey | John Constable, *Cloud Study* (1822), Tate Britain | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:%27Cloud_Study%27,_by_John_Constable,_1822,_Tate_Britain.JPG) | CC0 |
| book-garden.webp | Zara and the Number Garden | Claude Monet, *The Artist's Garden at Vétheuil* (1881), National Gallery of Art | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Claude_Monet,_The_Artist%27s_Garden_at_V%C3%A9theuil,_1881,_NGA_52189.jpg) | CC0 |
| book-habits.webp | Small Steps, Big Habits | Vincent van Gogh, *The Sower* (1888) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Vincent_van_Gogh_-_The_sower_-_Google_Art_Project.jpg) | Public domain |
| book-calm.webp | Calm Mind, Clear Day | Claude Monet, *Water Lilies* (1906), Art Institute of Chicago | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Claude_Monet_-_Water_Lilies_-_1906,_Ryerson.jpg) | Public domain |
| book-speak.webp | Speak with Confidence | Cesare Maccari, *Cicero Denounces Catiline* (1889) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Cicero_Denounces_Catiline_in_the_Roman_Senate_by_Cesare_Maccari_-_3.jpg) | Public domain |
| book-study.webp | Study Smarter: 10 Quick Tips | Johannes Vermeer, *The Astronomer* (1668) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Johannes_Vermeer_-_The_Astronomer_-_1668.jpg) | Public domain |
| book-bedtime.webp | A Bedtime Story Sampler | Vincent van Gogh, *The Starry Night* (1889) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Van_Gogh_-_Starry_Night_-_Google_Art_Project.jpg) | Public domain |
