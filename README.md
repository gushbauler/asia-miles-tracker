# Asia Miles Tracker

A static site with an Asia Miles award calculator, the current award prices, and how they have changed over time. It covers Cathay Pacific flights and partner airline flights.

## Updating prices

Prices live in `data/rates.json`: one row per distance band, per airline group, per date a chart took effect. To record a new chart, add six rows with the new `effective` date. Add a line to `data/changes.json` describing the change.

## Earning on paid tickets

`data/earning.json` holds Cathay's Asia Miles and Status Points earning table for Cathay Pacific flights (departures from 20 August 2025): one row per cabin, fare type, fare classes and distance band. The mile value benchmark (1.2 US cents) is `MILE_VALUE_CENTS` in `app.js`.

## Airports

`data/airports.json` holds airports with scheduled flights from [OurAirports](https://ourairports.com/data/) (public domain): IATA code, name, city, country and coordinates. Distances are great-circle miles.

This is a personal tracker and is not affiliated with Cathay Pacific.
