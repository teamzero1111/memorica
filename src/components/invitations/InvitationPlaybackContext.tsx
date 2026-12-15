"use client";

import { createContext } from "react";

// Media can be mounted behind the seal, but must not play until revealed.
export const InvitationPlaybackContext = createContext(false);
