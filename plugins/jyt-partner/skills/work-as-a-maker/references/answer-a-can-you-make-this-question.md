# Answer a designer who asked if I can make something

The partner was asked whether they can make a design, and wants to answer the questions and send their reply.

## Before you start

- Ask the partner each question. Never make up an answer, a price or a number of days for them.
- Nothing reaches the designer until the last step.

## Steps

1. `list_design_inquiries`: Find what the partner has been asked and which are still open.
2. `get_design_inquiry`: Read the design, its photos and every question. The questions cannot be guessed.
   - Needs: The inquiry id.
3. `list_capability_samples`: Look for a photo of something the partner already made that answers a question, before asking for a new photo.
   - Only if: A question asks for a photo.
4. `answer_design_inquiry`: Save the partner's answers as they give them, a few questions at a time. This saves only. The designer does not see it yet.
   - Needs: The partner's own answer to each question.
5. `submit_design_inquiry`: Send the reply to the designer: can make, cannot make, or can make with changes.
   - Needs: The partner's own verdict. If they want to give them: the number of days, a rough price and a closing note.
   - Ask first: Show the verdict and everything that will be sent. Say that this is what the designer reads.

## Done when

list_design_inquiries shows the inquiry as answered.
