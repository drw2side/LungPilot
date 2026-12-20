# Localization results and "Find me" script (Ayşegül)

Draft for the 2:00 and 4:00 slots in `DEMO_SCRIPT.md`. Change the words to your own.

## 2:00, how it works (about 45 seconds)

> Before the demo, the simulator takes about nine thousand pictures along the airways, and we note where each one was taken. That is our photo album.
>
> When you get lost, the AI gets one thing: what the camera sees now. It compares that with the album and lists the branches that look most alike.
>
> If one branch is clearly ahead, it tells you where you are. If two are close, it says "not sure" and picks a look. It asks: in which direction would these two places look most different? Then it looks there, and checks which guess was right.
>
> It never sees the true position. That is only used to score it.

We did not train a model. DINOv2 is an existing image model, used as it is. We chose two cut-offs on separate practice starts.

## 4:00, results (about 40 seconds)

Final run by Kayra: 110 hidden starts (seed 1), run once, up to 3 looks.

| | Away from splits (73) | | Near a split (37) | |
| --- | --- | --- | --- | --- |
| | Correct | Confidently wrong | Correct | Confidently wrong |
| One picture | 67 | 0 | 25 | 0 |
| Random looks | 73 | 0 | 30 | 0 |
| Chosen looks | 72 | 0 | 31 | 2 |

The rest stayed "not sure".

> From one picture, the AI finds the right branch in 92 of 110 hidden starts. With up to three looks, 103. It was confidently wrong twice, both right at a split, where two branch names meet.
>
> Does choosing the look beat looking at random? In this test, no: 103 each. But only 18 starts needed a look at all, too few to tell.

So we also ran 660 new practice starts (seed 3), which were not used to choose anything. 158 of them were "not sure" from one picture:

| Of the starts that needed a look | Away from splits (62) | | Near a split (96) | |
| --- | --- | --- | --- | --- |
| | Correct | Confidently wrong | Correct | Confidently wrong |
| Random looks | 51 | 0 | 36 | 3 |
| Chosen looks | 57 | 0 | 50 | 7 |

> On a larger set, 158 starts needed a look. Random looks solved 87 of them, chosen looks 107. So choosing does help. The catch is near splits, where it was also confidently wrong more often, 7 times against 3.

**Say both results.** The final run shows no difference. The larger run does, but it was done afterwards and is not the final test. Do not swap one for the other.

## If someone asks

- **Is it trained?** No. DINOv2 is used as it is. Only the cut-offs were chosen, on practice starts.
- **Is the score a percentage?** No. It is how similar two pictures are. What counts is the gap between the first and second branch.
- **Why is it so accurate?** The album and the live view come from the same simulator and the same airway. Real video would be much harder.
- **Where does it struggle?** Near splits, where parent and child are almost the same place. Away from splits, the pairs it hesitates over are mostly different places that look alike, such as LLL and LUL.
- **Does remembering earlier views help?** Probably. On the same 158 starts, using all the views solved 107 and using only the last one 94. Away from splits the gain is fairly clear (57 against 50 of 62), near a split it could be chance (50 against 44 of 96).
- **What happens when you drive forward?** The memory starts again. Following the scope along the airway is not built in the localizer.

Details, tables and commands are in `localization/README.md`.
