export const sections = {
  "hero": [
    "Hero & countdown",
    {
      "coupleNames": "text",
      "startsAt": "datetime"
    }
  ],
  "story": [
    "Our story",
    {
      "intro": "rich",
      "milestones": {
        "date": "text",
        "title": "text",
        "description": "long"
      }
    }
  ],
  "schedule": [
    "Event schedule",
    {
      "events": {
        "title": "text",
        "startsAt": "datetime",
        "endsAt": "datetime",
        "location": "text",
        "description": "long"
      }
    }
  ],
  "venue": [
    "Venue details",
    {
      "name": "text",
      "address": "text",
      "directions": "long",
      "parking": "long",
      "mapsUrl": "url",
      "photos": {
        "url": "url",
        "alt": "text"
      }
    }
  ],
  "gallery": [
    "Photo gallery",
    {
      "photos": {
        "url": "image",
        "alt": "text",
        "caption": "text"
      }
    }
  ],
  "gifts": [
    "Gifts & wishes",
    {
      "message": "long",
      "cashApp": "text",
      "cashAppQrUrl": "url",
      "zelle": "text",
      "zelleQrUrl": "url"
    }
  ],
  "dressCode": [
    "Dress code",
    {
      "attire": "long",
      "menAttire": "long",
      "womenAttire": "long",
      "menPalette": {
        "name": "text",
        "hex": "color"
      },
      "womenPalette": {
        "name": "text",
        "hex": "color"
      },
      "examples": {
        "url": "url",
        "alt": "text"
      }
    }
  ],
  "faq": [
    "Frequently asked questions",
    {
      "items": {
        "question": "text",
        "answer": "long"
      }
    }
  ],
  "saveTheDate": [
    "Save the date",
    {
      "calendarTitle": "text",
      "calendarDescription": "long",
      "calendarEndsAt": "datetime"
    }
  ],
  "rsvp": [
    "RSVP",
    {
      "intro": "long"
    }
  ]
};
