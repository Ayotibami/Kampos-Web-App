"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { ConfirmModal } from "@/components/ui/FeedbackModal";
import { LogOut } from "@/components/ui/icons";
import { useAuthStore } from "@/stores/authStore";
import { hardNavigate } from "@/lib/hardNavigate";

/** The logout trigger + its confirm modal, shared by the mobile Settings
 * hub and the desktop rail's footer so the flow only exists once. */
export function LogoutAction({ fullWidth = false }: { fullWidth?: boolean }) {
  const logout = useAuthStore((s) => s.logout);
  const [showConfirm, setShowConfirm] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  const handleLogout = async () => {
    setLoggingOut(true);
    await logout();
    // Fresh page load: wipes every page the browser remembered for this
    // person, so the next one to log in on this device can't be shown them.
    hardNavigate("/login");
  };

  return (
    <>
      <ConfirmModal
        open={showConfirm}
        onClose={() => setShowConfirm(false)}
        onConfirm={handleLogout}
        title="Oya naw, later things?"
        message="You go need login again next time you wan gist."
        confirmLabel="Log Out"
        loading={loggingOut}
        icon={<LogOut size={24} strokeWidth={2} />}
      />
      <Button
        variant="secondary"
        fullWidth={fullWidth}
        className="!border-danger !text-danger hover:!bg-danger/5"
        onClick={() => setShowConfirm(true)}
      >
        Logout
      </Button>
    </>
  );
}
