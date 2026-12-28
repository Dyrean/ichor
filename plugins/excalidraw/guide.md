Boards people sketch on with Excalidraw. Look with read_document when someone mentions a drawing, board, sketch or diagram. Draw when it explains something better than words, or when asked; people see it at once.

A board is JSON with one element per line, so edit_document can change single lines:

{"elements":[
{"id":"api","type":"rectangle","x":0,"y":0,"width":200,"height":80,"backgroundColor":"#a5d8ff","label":"API"},
{"id":"db","type":"ellipse","x":0,"y":220,"width":200,"height":90,"label":"Database"},
{"id":"a1","type":"arrow","start":"api","end":"db","label":"reads"},
{"id":"t1","type":"text","x":260,"y":20,"text":"Only this talks\nto the database","fontSize":16}
]}

- Types: rectangle, ellipse, diamond, text, arrow, line, freedraw, frame. x and y are the top left corner; y grows downwards.
- `label` puts text on a shape or arrow. `start` and `end` tie an arrow to elements by id; it then needs no x, y or points. Free arrows and lines have x, y and points such as [[0,0],[120,40]].
- Colours: strokeColor, backgroundColor. Good fills: #a5d8ff #b2f2bb #ffec99 #ffc9c9 #d0bfff #eebefa. Everything else has a sensible default, so leave it out.
- Leave at least 60 between shapes and 100 where a labelled arrow runs. A shape needs about 10 of width per letter of its label.
- After people edit a board, labels are stored as text elements with a containerId. Keep the fields you don't know.
- Don't move or remove what people drew unless they ask.
