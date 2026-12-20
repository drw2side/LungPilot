# Egemen's parts of the pitch

Draft for the two slots in `DEMO_SCRIPT.md`. Change the words to your own.

## 0:30 to 1:15, the problem (about 45 seconds)

> This is what you see through a bronchoscope: a narrow tunnel, and a few dark openings.
>
> Now look at these two pictures. They are from different places in the lung. Can you tell which is which?
>
> That is the problem. The airways keep splitting, and the openings look alike. It is easy to lose track of where you are, go back into a branch you already saw, and miss another one completely.
>
> A map only helps if you know where you are on it. So we built a simulated lung you can drive through, get lost in, and ask the AI: where am I?

Show these two while you say it, and pause after the question. The left one is the lingula in the left lung,
the right one is the middle lobe in the right lung.

| ![Left lung, lingula](images/lookalike_lingula.jpg) | ![Right lung, middle lobe](images/lookalike_rml.jpg) |
| --- | --- |

## 4:55, the team (about 10 seconds)

> Our airway comes from BronchSim, made by Andrea Jonas, with the model from Henry Guo and Chris Le Castillo. Thank you to them. We are Ayşegül, Esra, Kayra and Egemen. We would love your questions.

## If someone asks about the simulator

- **Is it a real lung?** The shape comes from one real CT scan. The color and light are ours.
- **Does the AI know where it is?** No. It gets the picture and the last move. The true position is only used for scoring and the fallback switch.
- **Why is it so accurate?** The map pictures and the live view come from the same simulator. Real video would be much harder.
- **How many branches?** 11. Smaller ones are visible, but you cannot drive into them.
- **Could a doctor use it?** No. It is a simulation for training and research.
