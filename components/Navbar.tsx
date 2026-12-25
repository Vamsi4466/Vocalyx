'use client';

// import { getCurrentUser, signOutUser, isDemoUser } from '@/lib/actions/user.actions';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import Image from "next/image";
import React, { useEffect, useState } from 'react'
import { cn } from '@/lib/utils';
import { Show, SignedIn, SignedOut, SignInButton, UserButton, useUser } from '@clerk/nextjs';

const navItems = [
    { label: "Library", href: "/" },
    { label: "Add new", href: "/books/new" },
    { label: "Pricing", href: "/subscriptions" },
]

const Navbar = () => {
    // const pathName = usePathname();
    // const [currentUser, setCurrentUser] = useState<any>(null);
    // const [isDemo, setIsDemo] = useState(false);

    // useEffect(() => {
    //     const fetchUser = async () => {
    //         const user = await getCurrentUser();
    //         setCurrentUser(user); // no redirect — a session (real or demo) always exists on any real page

    //         if (user) {
    //             const demoStatus = await isDemoUser(user);
    //             setIsDemo(demoStatus);
    //         }
    //     };
    //     fetchUser();
    // }, []);

    // if (!currentUser) return null;
    const pathName = usePathname();
    const { user } = useUser();

    return (
        <header className='w-full fixed z-50 bg-[var(--bg-primary)]'>
            <div className='wrapper navbar-height py-4 flex justify-between items-center'>
                <Link href="/" className='flex gap-0.5 items-center'>
                    <Image src="/assets/logo.png" alt="Vocalyx" width={42} height={26} />
                    <span className="logo-text">Vocalyx</span>
                </Link>

                <nav className='w-fit flex gap-7.5 items-center'>
                    {navItems.map(({ label, href }) => {
                        const isActive = pathName === href || (href !== '/' && pathName.startsWith(href));
                        return (
                            <Link
                                href={href}
                                key={label}
                                className={cn(
                                    'nav-link-base cursor-pointer',
                                    isActive ? 'nav-link-active' : 'text-black hover:opacity-70'
                                )}
                            >
                                {label}
                            </Link>
                        )
                    })}

                    {/* <div className='flex gap-7.5 items-center'>
                        {isDemo ? (
                            <Link href="/sign-in" className="nav-btn">
                                Sign Up
                            </Link>
                        ) : (
                            <button
                                onClick={async () => await signOutUser()}
                                className='cursor-pointer hover:opacity-70 transition'
                            >
                                Log Out
                            </button>
                        )}
                    </div> */}

                    <div className="flex gap-7.5 items-center">
                        <Show when="signed-out">
                            <SignInButton mode="modal" />
                        </Show>
                            
                        
                        <Show when="signed-in">
                            <div className="nav-user-link">
                                <UserButton />
                                {user?.firstName && (
                                    <Link href="/" className="nav-user-name">
                                        {user.firstName}
                                    </Link>
                                )}
                            </div>
                        </Show>
                            
                        
                    </div>
                </nav>
            </div>
        </header>
    )
}

export default Navbar;