import { ChannelSettingsForm } from "@/components/studio/channel-settings-form"
import { requireSession } from "@/lib/auth/require-session"

export default async function ChannelSettingsPage() {
  await requireSession("/studio/channel")

  return (
    <div className="flex flex-col gap-4 p-4 sm:p-6">
      <h1 className="text-h1">Channel Settings</h1>
      <ChannelSettingsForm />
    </div>
  )
}
