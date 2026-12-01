import { connection } from "next/server";
import { todayWib } from "../shared";
import { Admin } from "./workspace";

export default async function AdminPage() {
  await connection();
  return <Admin today={todayWib()} />;
}
