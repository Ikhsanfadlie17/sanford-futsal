import { connection } from "next/server";
import { todayWib } from "./shared";
import { Booking } from "./booking";

export default async function Home() {
  await connection();
  return <Booking today={todayWib()} />;
}
