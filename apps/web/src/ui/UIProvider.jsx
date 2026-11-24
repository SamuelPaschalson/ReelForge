import { createContext, useContext, useState } from "react";
import AuthModal from "../components/AuthModal.jsx";
import PlansModal from "../components/PlansModal.jsx";
import BrandKitModal from "../components/BrandKitModal.jsx";
import ConnectedAccountsModal from "../components/ConnectedAccountsModal.jsx";

const UICtx = createContext(null);
export const useUI = () => useContext(UICtx);

// Global modals + their openers, so any component can trigger them without
// prop-drilling through the router.
export function UIProvider({ children }) {
  const [modal, setModal] = useState(null); // 'auth' | 'plans' | 'brand' | 'connections'
  const api = {
    openAuth: () => setModal("auth"),
    openPlans: () => setModal("plans"),
    openBrand: () => setModal("brand"),
    openConnections: () => setModal("connections"),
    close: () => setModal(null),
  };
  return (
    <UICtx.Provider value={api}>
      {children}
      {modal === "auth" && <AuthModal onClose={api.close} />}
      {modal === "plans" && <PlansModal onClose={api.close} />}
      {modal === "brand" && <BrandKitModal onClose={api.close} onSignIn={api.openAuth} />}
      {modal === "connections" && <ConnectedAccountsModal onClose={api.close} onSignIn={api.openAuth} />}
    </UICtx.Provider>
  );
}
