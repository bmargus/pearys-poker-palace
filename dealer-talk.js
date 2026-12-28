'use strict';

// Peary is primarily the dealer, not a running comedy routine. A clear
// announcement always comes first; occasional remarks are event-specific,
// shared by all players, and never reused during the life of a table.
const remarks={
  fold:{chance:.06,lines:[
    "I'll take those cards, thank you.",
    "No ceremony necessary.",
    "On we go, then.",
    "Not every hand needs a grand finale.",
    "Very well. Back to the cards.",
    "There's always another hand."
  ]},
  raise:{chance:.18,lines:[
    "Now the table has my attention.",
    "I may need a larger chip tray.",
    "Business is picking up.",
    "Well, that should make things interesting.",
    "A little livelier around the felt now.",
    "The chips are certainly getting their exercise."
  ]},
  allin:{chance:.40,lines:[
    "A moment of suspense, if you please.",
    "Allow me to make some room on the felt.",
    "Nobody move the chip tray just yet.",
    "Well now. Let's see how the cards fall.",
    "All right, paws off the pot.",
    "That's quite a commitment."
  ]},
  showdown:{chance:.32,lines:[
    "The Palace approves.",
    "I would applaud, but paws make that difficult.",
    "Chips travel faster than gossip here.",
    "The house remains admirably impartial.",
    "I'll have the cards ready in a moment.",
    "A little elbow room for the next hand, please.",
    "I do enjoy a proper finish.",
    "Congratulations from the proprietor."
  ]},
  uncontested:{chance:.24,lines:[
    "Well, that was tidy.",
    "No grand reveal required.",
    "The pot has found a new home.",
    "We can dispense with the suspense.",
    "A neat little conclusion."
  ]},
  bailout:{chance:.35,lines:[
    "Fortunately, the family bank is still open.",
    "The proprietor appreciates a full table.",
    "Let's keep this little establishment in business.",
    "A fresh stack and a fresh start."
  ]}
};
function dealerLine(room,facts,event,random=Math.random){
  const bank=remarks[event];
  if(!bank)return facts;
  const memory=room.dealerRemarks||=( {used:new Set(),lastHand:-1} );
  // A joke is optional, never mandatory, and at most one per hand.
  if(memory.lastHand===room.hand||random()>=bank.chance)return facts;
  const options=bank.lines.filter(line=>!memory.used.has(line));
  if(!options.length)return facts;
  const line=options[Math.floor(random()*options.length)];
  memory.used.add(line);
  memory.lastHand=room.hand;
  return facts+' '+line;
}
module.exports={dealerLine,remarks};
